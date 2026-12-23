import math
import statistics
from collections import defaultdict
from contextlib import contextmanager
from datetime import date, datetime, time, timedelta

import duckdb

from . import catalog, config, store
from .timeutil import date_range, epoch_of, iso_local

ISO = "%Y-%m-%d"
INTERVALS = ("hour", "day", "week", "month")
AGGS = ("sum", "avg", "min", "max", "last")


class ApiError(Exception):
    def __init__(self, status, code, message, details=None):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.details = details


@contextmanager
def open_con():
    active = store.get_active()
    if not active:
        yield None
        return
    path = store.dataset_path(active)
    if not path.exists():
        yield None
        return
    con = duckdb.connect(str(path), read_only=True)
    try:
        yield con
    finally:
        con.close()


def _num(v, nd=2):
    if v is None:
        return None
    return round(float(v), nd)


def _rows(con, sql, params=None):
    cur = con.execute(sql, params or [])
    cols = [d[0] for d in cur.description]
    return [dict(zip(cols, r)) for r in cur.fetchall()]


def resolve_period(from_s, to_s, default_days=30):
    today = datetime.now(config.TZ).date()
    to_d = date.fromisoformat(to_s) if to_s else today
    from_d = date.fromisoformat(from_s) if from_s else to_d - timedelta(days=default_days - 1)
    if from_d > to_d:
        raise ApiError(400, "invalid_range", "Начало периода позже конца")
    return from_d, to_d


def _bounds(from_d, to_d):
    return datetime.combine(from_d, time.min), datetime.combine(to_d + timedelta(days=1), time.min)


def _bucket_key(dt, interval):
    if interval == "hour":
        return dt.strftime("%Y-%m-%dT%H:00")
    if interval == "week":
        return (dt.date() - timedelta(days=dt.weekday())).isoformat()
    if interval == "month":
        return dt.strftime("%Y-%m-01")
    return dt.date().isoformat()


def _all_buckets(from_d, to_d, interval):
    out = []
    if interval == "hour":
        cur = datetime.combine(from_d, time.min)
        end = datetime.combine(to_d + timedelta(days=1), time.min)
        while cur < end:
            out.append(cur.strftime("%Y-%m-%dT%H:00"))
            cur += timedelta(hours=1)
    elif interval == "day":
        for d in date_range(from_d, to_d):
            out.append(d.isoformat())
    elif interval == "week":
        d = from_d - timedelta(days=from_d.weekday())
        while d <= to_d:
            out.append(d.isoformat())
            d += timedelta(days=7)
    elif interval == "month":
        d = from_d.replace(day=1)
        while d <= to_d:
            out.append(d.isoformat())
            if d.month == 12:
                d = d.replace(year=d.year + 1, month=1)
            else:
                d = d.replace(month=d.month + 1)
    return out


def _metric_sql_series(con, slug, from_d, to_d, interval, agg):
    f_dt, t_dt = _bounds(from_d, to_d)
    raw = _rows(con, f"""
        SELECT date_trunc('{interval}', start_ts) AS bucket,
               count(*) AS n, sum(value_num) AS s, avg(value_num) AS a,
               min(value_num) AS mn, max(value_num) AS mx,
               arg_max(value_num, start_ts) AS last_v
        FROM records
        WHERE slug = ? AND start_ts >= ? AND start_ts < ? AND value_num IS NOT NULL
        GROUP BY 1 ORDER BY 1
    """, [slug, f_dt, t_dt])
    m = catalog.BY_SLUG.get(slug)
    unit = m.unit if m else ""
    out = {}
    for r in raw:
        key = _bucket_key(r["bucket"], interval)
        agg_eff = agg or (m.agg if m else "avg")
        v = {"sum": r["s"], "avg": r["a"], "min": r["mn"], "max": r["mx"], "last": r["last_v"]}[agg_eff]
        out[key] = {
            "bucket": key,
            "value": _num(v, 4),
            "min": _num(r["mn"], 4),
            "max": _num(r["mx"], 4),
            "count": int(r["n"]),
        }
    return out, unit


def get_metric(con, slug, from_d, to_d, interval="day", agg=None, include_baseline=False):
    if interval not in INTERVALS:
        raise ApiError(400, "invalid_interval", "interval должен быть hour|day|week|month")
    if agg:
        if agg == "auto":
            agg = None
        elif agg not in AGGS:
            raise ApiError(400, "invalid_agg", "Недопустимый agg")
    if slug == "bmi":
        res = _bmi_series(con, from_d, to_d, interval)
        res["agg"] = "last"
        return res
    m = catalog.BY_SLUG.get(slug) or catalog.BY_HK.get(slug)
    if m is None:
        raise ApiError(404, "unknown_type", f"Неизвестный тип: {slug}")
    if agg is None:
        agg = m.agg
    if m.agg == "sum" and agg not in ("sum", "avg", "min", "max"):
        agg = "sum"
    mapped, unit = _metric_sql_series(con, m.slug, from_d, to_d, interval, agg)
    buckets = _all_buckets(from_d, to_d, interval)
    if m.agg == "sum":
        series = []
        for b in buckets:
            if b in mapped:
                series.append(mapped[b])
            else:
                series.append({"bucket": b, "value": 0.0, "min": None, "max": None, "count": 0})
    elif len(buckets) <= 1200:
        series = [mapped.get(b, {"bucket": b, "value": None, "min": None, "max": None, "count": 0}) for b in buckets]
    else:
        series = [mapped[b] for b in sorted(mapped)]
    totals = _totals(series, m.agg, agg)
    result = {
        "slug": m.slug, "title": m.title_ru, "titleEn": m.title_en, "unit": unit,
        "agg": agg, "interval": interval, "from": from_d.isoformat(), "to": to_d.isoformat(),
        "series": series, "totals": totals, "system": m.system, "precision": m.precision,
    }
    if include_baseline:
        daily = series if interval == "day" else _daily_values(con, m.slug, from_d, to_d)
        result["baseline"] = _baseline(daily)
    return result


def _totals(series, metric_agg, agg):
    vals = [p["value"] for p in series if p.get("value") is not None and p.get("count", 1) > 0]
    if not vals:
        return None
    if agg == "sum":
        return {"sum": _num(sum(vals), 2), "avg": _num(sum(vals) / len(vals), 2), "days": len(vals)}
    return {
        "avg": _num(sum(vals) / len(vals), 3),
        "min": _num(min(vals), 3),
        "max": _num(max(vals), 3),
        "n": len(vals),
    }


def _daily_values(con, slug, from_d, to_d):
    mapped, _ = _metric_sql_series(con, slug, from_d, to_d, "day", None)
    return [mapped[b] for b in sorted(mapped)]


def _bmi_series(con, from_d, to_d, interval):
    h = con.execute("SELECT value_num FROM records WHERE slug='height' AND value_num IS NOT NULL ORDER BY start_ts DESC LIMIT 1").fetchone()
    if not h or not h[0]:
        return {"slug": "bmi", "title": "BMI", "titleEn": "Body Mass Index", "unit": "kg/m²", "agg": "last",
                "interval": interval, "from": from_d.isoformat(), "to": to_d.isoformat(), "series": [], "totals": None,
                "system": "body", "precision": 1}
    height_m = h[0] / 100.0
    mapped, _ = _metric_sql_series(con, "bodyMass", from_d, to_d, interval, "last")
    out = {}
    for k, p in mapped.items():
        if p["value"] is not None:
            out[k] = {"bucket": k, "value": _num(p["value"] / (height_m * height_m), 2), "min": None, "max": None, "count": p["count"]}
    series = [out[b] for b in sorted(out)]
    return {"slug": "bmi", "title": "BMI", "titleEn": "Body Mass Index", "unit": "kg/m²", "agg": "last",
            "interval": interval, "from": from_d.isoformat(), "to": to_d.isoformat(), "series": series,
            "totals": _totals(series, "last", "last"), "system": "body", "precision": 1}


def _baseline(daily_series, window=28, min_points=14):
    values = {p["bucket"]: p["value"] for p in daily_series if p.get("value") is not None and p.get("count", 1) > 0}
    if not values:
        return {"method": "rolling median ± 1.4826·MAD", "windowDays": window, "minPoints": min_points,
                "points": [], "forming": True}
    dates = sorted(values)
    first = date.fromisoformat(dates[0])
    last = date.fromisoformat(dates[-1])
    points = []
    for d in date_range(first, last):
        lo = d - timedelta(days=window - 1)
        window_vals = [values[x.isoformat()] for x in date_range(lo, d) if x.isoformat() in values]
        if len(window_vals) < min_points:
            continue
        med = statistics.median(window_vals)
        mad = statistics.median([abs(v - med) for v in window_vals])
        points.append({
            "bucket": d.isoformat(), "median": _num(med, 3),
            "low": _num(med - 1.4826 * mad, 3), "high": _num(med + 1.4826 * mad, 3),
        })
    return {"method": "rolling median ± 1.4826·MAD", "windowDays": window, "minPoints": min_points,
            "points": points, "forming": len(points) == 0}


# ---------- availability / catalog ----------

def availability(con):
    if con is None:
        return {}
    rows = con.execute("""
        SELECT slug, count(*) AS cnt, min(start_ts) AS mn, max(end_ts) AS mx
        FROM records WHERE slug IS NOT NULL AND slug != ''
        GROUP BY slug
    """).fetchall()
    out = {}
    for slug, cnt, mn, mx in rows:
        out[slug] = {
            "count": int(cnt),
            "from": mn.date().isoformat() if mn else None,
            "to": mx.date().isoformat() if mx else None,
        }
    try:
        nights = con.execute("SELECT count(*), min(date), max(date) FROM sleep_nights WHERE total_asleep_min > 0").fetchone()
        if nights and nights[0]:
            out["sleep"] = {"count": int(nights[0]), "from": nights[1].isoformat() if nights[1] else None,
                            "to": nights[2].isoformat() if nights[2] else None}
    except Exception:
        pass
    return out


def dataset_info(con):
    if con is None:
        return None
    state = store.read_state()
    active = state.get("active")
    meta = store.get_import(active) if active else None
    info = {
        "importId": active,
        "active": active,
        "previous": state.get("previous"),
        "importedAt": meta.get("finishedAt") if meta else None,
        "period": meta.get("period") if meta else None,
        "counts": meta.get("counts") if meta else None,
        "warnings": meta.get("warnings", []) if meta else [],
    }
    try:
        c = con.execute("SELECT count(*) FROM records").fetchone()[0]
        info["records"] = int(c)
        w = con.execute("SELECT count(*), coalesce(sum(duration_min),0) FROM workouts").fetchone()
        info["workouts"] = int(w[0])
        info["workoutMinutes"] = round(float(w[1]), 1)
        n = con.execute("SELECT count(*) FROM sleep_nights").fetchone()[0]
        info["sleepNights"] = int(n)
    except Exception:
        pass
    return info


def catalog_payload(avail):
    out = []
    for m in catalog._CATALOG:
        a = avail.get(m.slug) or {}
        out.append({
            "slug": m.slug, "title": m.title_ru, "titleEn": m.title_en, "unit": m.unit, "system": m.system,
            "agg": m.agg, "precision": m.precision, "available": bool(a.get("count")),
            "count": a.get("count", 0), "from": a.get("from"), "to": a.get("to"),
            "hkTypes": list(m.hk_types),
        })
    sleep = avail.get("sleep") or {}
    out.append({"slug": "sleep", "title": "Сон", "titleEn": "Sleep", "unit": "min", "system": "sleep",
                "agg": "sum", "precision": 0, "available": bool(sleep.get("count")),
                "count": sleep.get("count", 0), "from": sleep.get("from"), "to": sleep.get("to"), "hkTypes": []})
    return out


# ---------- helper series builds ----------

def _simple_metric(con, slug, from_d, to_d, agg=None):
    res = get_metric(con, slug, from_d, to_d, "day", agg)
    return res


def _metric_map(con, slug, from_d, to_d, agg=None):
    res = get_metric(con, slug, from_d, to_d, "day", agg)
    return {p["bucket"]: p["value"] for p in res["series"] if p.get("value") is not None and p.get("count", 1) > 0}


def _sleep_map(con, from_d, to_d):
    rows = con.execute(
        "SELECT date, total_asleep_min, efficiency_pct, bedtime, wake_ts, deep_min, core_min, rem_min, awake_min, primary_source "
        "FROM sleep_nights WHERE date >= ? AND date <= ? AND total_asleep_min > 0 ORDER BY date",
        [from_d, to_d],
    ).fetchall()
    return rows


def _sleep_daily(con, from_d, to_d):
    rows = _sleep_map(con, from_d, to_d)
    return {r[0].isoformat(): float(r[1]) for r in rows}


def _workout_load(con, from_d, to_d):
    rows = con.execute("""
        SELECT date_trunc('day', start_ts)::DATE AS d,
               sum(duration_min * COALESCE(avg_hr, 120) / 100.0) AS load,
               sum(duration_min) AS minutes
        FROM workouts WHERE start_ts >= ? AND start_ts < ?
        GROUP BY 1
    """, list(_bounds(from_d, to_d))).fetchall()
    return {r[0].isoformat(): float(r[1] or 0) for r in rows}, {r[0].isoformat(): float(r[2] or 0) for r in rows}


def _period_prev(from_d, to_d):
    n = (to_d - from_d).days + 1
    prev_to = from_d - timedelta(days=1)
    prev_from = prev_to - timedelta(days=n - 1)
    return prev_from, prev_to


# ---------- overview ----------

def _card_value(con, slug, from_d, to_d, agg=None, mode="avg"):
    if slug == "sleep":
        sm = _sleep_daily(con, from_d, to_d)
        if not sm:
            return None
        vals = list(sm.values())
        return sum(vals) / len(vals) if mode == "avg" else sum(vals)
    res = get_metric(con, slug, from_d, to_d, "day", agg)
    t = res["totals"]
    if not t:
        return None
    if mode == "last":
        s = [p for p in res["series"] if p.get("value") is not None and p.get("count", 1) > 0]
        return s[-1]["value"] if s else None
    if mode == "sum":
        return t.get("sum", t.get("avg"))
    return t.get("avg")


def overview(con, from_d, to_d, settings):
    avail = availability(con)
    pf, pt = _period_prev(from_d, to_d)
    n_days = (to_d - from_d).days + 1

    cards = []
    specs = [
        ("steps", "Шаги", "steps", "avg", 0),
        ("restingHeartRate", "Пульс в покое", "bpm", "avg", 0),
        ("hrv", "HRV SDNN", "ms", "avg", 0),
        ("sleep", "Сон", "min", "avg", 0),
        ("activeEnergy", "Активная энергия", "kcal", "avg", 0),
        ("respiratoryRate", "Частота дыхания", "br/min", "avg", 1),
    ]
    for slug, title, unit, mode, nd in specs:
        cur = _card_value(con, slug, from_d, to_d, mode=mode)
        prev = _card_value(con, slug, pf, pt, mode=mode)
        delta = None
        if cur is not None and prev not in (None, 0):
            delta = round((cur - prev) / prev * 100, 1)
        # coverage
        if slug == "sleep":
            cov = len(_sleep_daily(con, from_d, to_d))
        else:
            cov = len([p for p in get_metric(con, slug, from_d, to_d, "day")["series"] if p.get("count", 1) > 0])
        hist = []
        if slug == "sleep":
            sm = _sleep_daily(con, from_d, to_d)
            hist = [{"bucket": d, "value": sm.get(d)} for d in [x.isoformat() for x in date_range(from_d, to_d)]]
        else:
            hist = [{"bucket": p["bucket"], "value": p["value"] if p.get("count", 1) > 0 else None}
                    for p in get_metric(con, slug, from_d, to_d, "day")["series"]]
        cards.append({
            "slug": slug, "title": title, "unit": unit, "value": _num(cur, nd),
            "deltaPct": delta, "daysWithData": cov, "totalDays": n_days,
            "series": hist[-90:], "available": cur is not None,
        })

    rec = compute_recovery(con, to_d, settings)

    wk_rows = con.execute("""
        SELECT id, title, type, start_ts, end_ts, duration_min, distance_km, avg_hr, energy_kcal, route_id
        FROM workouts WHERE start_ts >= ? AND start_ts < ? ORDER BY start_ts DESC LIMIT 5
    """, list(_bounds(from_d, to_d))).fetchall()
    recent_workouts = [{
        "id": w[0], "title": w[1], "type": w[2], "start": iso_local(w[3]), "end": iso_local(w[4]),
        "durationMin": _num(w[5], 1), "distanceKm": _num(w[6], 2), "avgHeartRate": _num(w[7], 0),
        "energyKcal": _num(w[8], 0), "routeAvailable": bool(w[9]),
    } for w in wk_rows]

    # 7-day trends: compare last 7 days of period vs previous 7 days
    trend_end = to_d
    trend_start = max(from_d, to_d - timedelta(days=6))
    tpf, tpt = _period_prev(trend_start, trend_end)
    trends = []
    for slug, title, unit, mode in [
        ("steps", "Шаги", "steps", "avg"), ("restingHeartRate", "Пульс в покое", "bpm", "avg"),
        ("hrv", "HRV", "ms", "avg"), ("sleep", "Сон", "min", "avg"), ("activeEnergy", "Энергия", "kcal", "avg"),
    ]:
        a = _card_value(con, slug, trend_start, trend_end, mode=mode)
        b = _card_value(con, slug, tpf, tpt, mode=mode)
        delta = round((a - b) / b * 100, 1) if a is not None and b not in (None, 0) else None
        trends.append({"slug": slug, "title": title, "unit": unit, "value": _num(a, 1), "deltaPct": delta})

    # coverage over period
    day_any = len(_metric_map(con, "steps", from_d, to_d)) or len(_sleep_daily(con, from_d, to_d))
    sources = con.execute("SELECT DISTINCT source FROM records WHERE start_ts >= ? AND start_ts < ? ORDER BY source LIMIT 12",
                          list(_bounds(from_d, to_d))).fetchall()
    last_record = con.execute("SELECT max(start_ts) FROM records WHERE start_ts < ?", [datetime.combine(to_d + timedelta(days=1), time.min)]).fetchone()

    return {
        "from": from_d.isoformat(), "to": to_d.isoformat(), "totalDays": n_days,
        "generatedAt": iso_local(datetime.now(config.TZ).replace(tzinfo=None)),
        "cards": cards, "recovery": rec,
        "recentWorkouts": recent_workouts, "trends": trends,
        "insights": _insights(con, from_d, to_d, settings),
        "coverage": {"daysWithAnyData": day_any, "totalDays": n_days,
                     "sources": [s[0] for s in sources if s[0]],
                     "lastRecordAt": iso_local(last_record[0]) if last_record and last_record[0] else None},
        "availability": avail,
        "dataset": dataset_info(con),
        "settings": settings,
        "atlas": _atlas(con, to_d, settings),
    }


def _atlas(con, to_d, settings):
    start = to_d - timedelta(days=27)
    def domain(key, title_en, title_ru, slug, unit, agg="avg", nd=1):
        if slug == "sleep":
            mp = _sleep_daily(con, start, to_d)
            cur, _n = _window_avg(mp, to_d, 7)
        else:
            mp = _metric_map(con, slug, start, to_d, agg)
            cur, _n = _window_avg(mp, to_d, 7)
        base = _baseline_for_day(mp, to_d, 28, 0)
        z = _z(cur, base)
        return {"key": key, "title": title_ru, "titleEn": title_en, "value": _num(cur, nd),
                "unit": unit, "z": _num(z, 2) if z is not None else None,
                "available": cur is not None and z is not None}
    domains = [
        domain("heart", "Heart", "Сердце", "restingHeartRate", "bpm", "avg", 0),
        domain("sleep", "Sleep", "Сон", "sleep", "min", "avg", 0),
        domain("activity", "Activity", "Активность", "steps", "steps", "sum", 0),
        domain("respiratory", "Respiratory", "Дыхание", "respiratoryRate", "br/min", "avg", 1),
        domain("body", "Body", "Тело", "bodyMass", "kg", "last", 1),
    ]
    rec = compute_recovery(con, to_d, settings)
    domains.insert(2, {
        "key": "recovery", "title": "Восстановление", "titleEn": "Recovery",
        "value": rec.get("score"), "unit": "/100",
        "z": round((rec["score"] - 50.0) / 20.0, 2) if rec.get("score") is not None else None,
        "available": rec.get("available", False),
    })
    return domains


def _insights(con, from_d, to_d, settings):
    out = []
    te = to_d
    ts = max(from_d, to_d - timedelta(days=6))
    pf, pt = _period_prev(ts, te)
    checks = [
        ("hrv", "HRV SDNN", "мс", 0),
        ("restingHeartRate", "Пульс в покое", "bpm", 0),
        ("steps", "Шаги", "steps", 0),
        ("sleep", "Сон", "min", 0),
        ("activeEnergy", "Активная энергия", "ккал", 0),
    ]
    for slug, title, unit, nd in checks:
        a = _card_value(con, slug, ts, te)
        b = _card_value(con, slug, pf, pt)
        if a is None or b in (None, 0):
            continue
        delta = (a - b) / b * 100
        if abs(delta) < 1.5:
            if slug in ("hour" if False else "sleep", "restingHeartRate"):
                out.append({"kind": "neutral", "text": f"{title}: {_fmt_metric(a, nd, unit)} — без существенных изменений к предыдущей неделе.", "slug": slug})
            continue
        direction = "выше" if delta > 0 else "ниже"
        out.append({
            "kind": "change", "slug": slug,
            "text": f"{title}: {_fmt_metric(a, nd, unit)} за 7 дней — на {abs(delta):.0f}% {direction} предыдущей недели.",
            "deltaPct": round(delta, 1),
        })
    rec = compute_recovery(con, to_d, settings)
    if rec.get("available"):
        out.append({"kind": "recovery", "slug": "recovery",
                    "text": f"Индекс восстановления: {rec['score']:.0f}/100 (алгоритм SALUS v{rec['version']}, не медицинский показатель)."})
    return out[:6]


def _fmt_metric(v, nd, unit):
    if v is None:
        return "—"
    if unit == "min":
        total = int(round(v))
        return f"{total // 60} ч {total % 60:02d} мин"
    if unit == "steps":
        return f"{int(round(v)):,}".replace(",", " ")
    return f"{v:.{nd}f} {unit}"


# ---------- cardio ----------

def _zones(values, counts, hr_max):
    bounds = [0.5, 0.6, 0.7, 0.8, 0.9, 1.01]
    total = sum(counts) or 1
    out = []
    for i in range(5):
        lo = bounds[i] * hr_max
        hi = bounds[i + 1] * hr_max
        cnt = 0
        for v, c in zip(values, counts):
            if v is None:
                continue
            if (i == 0 and v < hi) or (lo <= v < hi) or (i == 4 and v >= hr_max * 0.9):
                cnt += c
        out.append({"zone": i + 1, "fromBpm": round(lo), "toBpm": round(hi if i < 4 else hr_max),
                    "pct": round(100 * cnt / total, 1), "count": int(cnt)})
    return out


def _histogram(values, bins=12):
    vals = [v for v in values if v is not None]
    if not vals:
        return []
    lo, hi = min(vals), max(vals)
    if hi - lo < 1e-9:
        return [{"from": _num(lo, 1), "to": _num(hi, 1), "count": len(vals)}]
    step = (hi - lo) / bins
    out = [{"from": _num(lo + i * step, 1), "to": _num(lo + (i + 1) * step, 1), "count": 0} for i in range(bins)]
    for v in vals:
        idx = min(bins - 1, int((v - lo) / step))
        out[idx]["count"] += 1
    return out


def cardio(con, from_d, to_d, settings):
    hr = get_metric(con, "heartRate", from_d, to_d, "day", "avg")
    rhr = get_metric(con, "restingHeartRate", from_d, to_d, "day", "avg", include_baseline=True)
    whr = get_metric(con, "walkingHeartRateAverage", from_d, to_d, "day", "avg")
    hrv = get_metric(con, "hrv", from_d, to_d, "day", "avg", include_baseline=True)
    vo2 = get_metric(con, "vo2Max", from_d, to_d, "day", "last", include_baseline=True)
    hrr = get_metric(con, "heartRateRecovery", from_d, to_d, "day", "avg")
    hrv_values = [r[0] for r in con.execute(
        "SELECT value_num FROM records WHERE slug='hrv' AND start_ts >= ? AND start_ts < ? AND value_num IS NOT NULL",
        list(_bounds(from_d, to_d))).fetchall()]
    hourly_rows = _rows(con, """
        SELECT isodow(start_ts) AS wd, hour(start_ts) AS hr, avg(value_num) AS v, count(*) AS n
        FROM records WHERE slug='heartRate' AND start_ts >= ? AND start_ts < ?
        GROUP BY 1, 2
    """, list(_bounds(from_d, to_d)))
    day_rows = con.execute("""
        SELECT avg(value_num) FILTER (WHERE hour(start_ts) BETWEEN 0 AND 5),
               avg(value_num) FILTER (WHERE hour(start_ts) BETWEEN 6 AND 21),
               avg(value_num) FILTER (WHERE isodow(start_ts) IN (6, 7)),
               avg(value_num) FILTER (WHERE isodow(start_ts) BETWEEN 1 AND 5)
        FROM records WHERE slug='heartRate' AND start_ts >= ? AND start_ts < ?
    """, list(_bounds(from_d, to_d))).fetchone()
    zone_raw = con.execute("""
        SELECT round(value_num) AS v, count(*) FROM records
        WHERE slug='heartRate' AND start_ts >= ? AND start_ts < ? AND value_num IS NOT NULL
        GROUP BY 1 ORDER BY 1
    """, list(_bounds(from_d, to_d))).fetchall()
    hr_max = settings.get("hrMax")
    zones = _zones([r[0] for r in zone_raw], [r[1] for r in zone_raw], float(hr_max)) if hr_max else None
    weekday = []
    wd_rows = {int(r[0]): r[1] for r in con.execute(
        "SELECT isodow(start_ts), avg(value_num) FROM records WHERE slug='restingHeartRate' AND start_ts >= ? AND start_ts < ? GROUP BY 1",
        list(_bounds(from_d, to_d))).fetchall()}
    names = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"]
    for i, nm in enumerate(names):
        weekday.append({"day": nm, "value": _num(wd_rows.get(i + 1), 1)})
    hp = con.execute("SELECT avg(value_num) FROM records WHERE slug='heartRate' AND start_ts >= ? AND start_ts < ?",
                     list(_bounds(from_d, to_d))).fetchone()
    ecg_warn = any("ecg_not_supported" in w for w in (dataset_info(con) or {}).get("warnings", []))
    return {
        "heartRate": hr, "restingHeartRate": rhr, "walkingHeartRate": whr, "hrv": hrv, "vo2Max": vo2,
        "heartRateRecovery": hrr,
        "hrvDistribution": _histogram(hrv_values, 12),
        "hourlyHeatmap": [{"weekday": int(r["wd"]), "hour": int(r["hr"]), "value": _num(r["v"], 1), "count": int(r["n"])} for r in hourly_rows],
        "dayNight": {"night": _num(day_rows[0] if day_rows else None, 1), "day": _num(day_rows[1] if day_rows else None, 1),
                     "weekend": _num(day_rows[2] if day_rows else None, 1), "weekday": _num(day_rows[3] if day_rows else None, 1)},
        "weekdayResting": weekday,
        "zones": zones,
        "zonesConfigured": bool(hr_max),
        "zonesMode": "доля измерений пульса, %",
        "avgHeartRate": _num(hp[0] if hp else None, 0),
        "ventricular": {"available": bool(hrv_values), "note": "HRV SDNN — вариабельность ритма"},
        "ecg": {"available": False, "note": "ЭКГ-сигнал и классификации в этой версии не отображаются" + (" (файлы ЭКГ присутствуют в архиве)" if ecg_warn else "")},
    }


# ---------- sleep ----------

def sleep_section(con, from_d, to_d, settings):
    rows = _sleep_map(con, from_d, to_d)
    nights = []
    for r in rows:
        nights.append({
            "date": r[0].isoformat(), "totalAsleepMin": _num(r[1], 1), "efficiencyPct": _num(r[2], 1),
            "bedtime": iso_local(r[3]), "wakeTime": iso_local(r[4]),
            "deepMin": _num(r[5], 1), "coreMin": _num(r[6], 1), "remMin": _num(r[7], 1), "awakeMin": _num(r[8], 1),
            "primarySource": r[9] if len(r) > 9 else None,
        })
    totals = None
    if nights:
        n = len(nights)
        totals = {
            "nights": n,
            "avgTotalAsleepMin": round(sum(x["totalAsleepMin"] or 0 for x in nights) / n, 1),
            "avgEfficiencyPct": round(sum(x["efficiencyPct"] or 0 for x in nights) / n, 1),
            "avgDeepMin": round(sum(x["deepMin"] or 0 for x in nights) / n, 1),
            "avgCoreMin": round(sum(x["coreMin"] or 0 for x in nights) / n, 1),
            "avgRemMin": round(sum(x["remMin"] or 0 for x in nights) / n, 1),
            "avgAwakeMin": round(sum(x["awakeMin"] or 0 for x in nights) / n, 1),
        }
    target = float(settings.get("sleepTargetMin") or 480)
    debt = []
    cumulative = 0.0
    by_date = {n["date"]: n for n in nights}
    for d in date_range(from_d, to_d):
        n = by_date.get(d.isoformat())
        if n:
            cumulative += max(0.0, target - (n["totalAsleepMin"] or 0))
        debt.append({"bucket": d.isoformat(), "value": round(cumulative, 1)})
    # sleep physiological signals per night
    physio_rows = _rows(con, """
        SELECT n.date,
               avg(r.value_num) FILTER (WHERE r.slug='heartRate') AS hr,
               avg(r.value_num) FILTER (WHERE r.slug='hrv') AS hrv,
               avg(r.value_num) FILTER (WHERE r.slug='respiratoryRate') AS rr,
               avg(r.value_num) FILTER (WHERE r.slug='oxygenSaturation') AS spo2,
               avg(r.value_num) FILTER (WHERE r.slug='wristTemperature') AS wt
        FROM sleep_nights n
        JOIN records r ON r.start_ts >= n.bedtime AND r.start_ts <= n.wake_ts
        WHERE n.date >= ? AND n.date <= ? AND n.total_asleep_min > 0
        GROUP BY 1 ORDER BY 1
    """, [from_d, to_d])
    physio = {r["date"].isoformat(): {k: _num(r[k], 2) for k in ("hr", "hrv", "rr", "spo2", "wt")} for r in physio_rows}
    for n in nights:
        n["signals"] = physio.get(n["date"], {})
    # stage proportions
    stages = None
    if totals:
        stage_sum = totals["avgDeepMin"] + totals["avgCoreMin"] + totals["avgRemMin"] + totals["avgAwakeMin"]
        if stage_sum > 0:
            stages = {k: round(100 * totals[f"avg{k}Min"] / stage_sum, 1) for k in ("Deep", "Core", "Rem", "Awake")}
    return {
        "from": from_d.isoformat(), "to": to_d.isoformat(), "nights": nights, "totals": totals,
        "stageShare": stages, "debt": debt, "sleepTargetMin": target,
        "formula": "efficiency = totalAsleep / timeInBed; sleepDebt = Σ max(0, target − asleep)",
    }


def sleep_night(con, date_s, settings):
    try:
        d = date.fromisoformat(date_s)
    except Exception:
        raise ApiError(400, "invalid_date", "Некорректная дата ночи")
    row = con.execute("""SELECT date, bedtime, wake_ts, total_asleep_min, deep_min, core_min, rem_min, awake_min,
                                inbed_min, efficiency_pct, source_count, primary_source
                         FROM sleep_nights WHERE date = ?""", [d]).fetchone()
    if not row:
        raise ApiError(404, "unknown_sleep_night", "Ночь не найдена")
    stages = con.execute("SELECT start_ts, end_ts, stage FROM sleep_stages WHERE date = ? ORDER BY start_ts", [d]).fetchall()
    hr = con.execute("SELECT start_ts, value_num FROM records WHERE slug='heartRate' AND start_ts >= ? AND start_ts <= ? AND value_num IS NOT NULL ORDER BY start_ts",
                     [row[1], row[2]]).fetchall()
    rr = con.execute("SELECT start_ts, value_num FROM records WHERE slug='respiratoryRate' AND start_ts >= ? AND start_ts <= ? AND value_num IS NOT NULL ORDER BY start_ts",
                     [row[1], row[2]]).fetchall()
    spo2 = con.execute("SELECT start_ts, value_num FROM records WHERE slug='oxygenSaturation' AND start_ts >= ? AND start_ts <= ? AND value_num IS NOT NULL ORDER BY start_ts",
                       [row[1], row[2]]).fetchall()
    return {
        "date": row[0].isoformat(), "bedtime": iso_local(row[1]), "wakeTime": iso_local(row[2]),
        "totalAsleepMin": _num(row[3], 1), "deepMin": _num(row[4], 1), "coreMin": _num(row[5], 1),
        "remMin": _num(row[6], 1), "awakeMin": _num(row[7], 1), "inbedMin": _num(row[8], 1),
        "efficiencyPct": _num(row[9], 1), "sourceCount": row[10], "primarySource": row[11],
        "stages": [{"start": iso_local(s), "end": iso_local(e), "stage": st} for s, e, st in stages],
        "heartRate": [{"t": iso_local(t), "v": _num(v, 0)} for t, v in hr],
        "respiratory": [{"t": iso_local(t), "v": _num(v, 1)} for t, v in rr],
        "oxygen": [{"t": iso_local(t), "v": _num(v, 1)} for t, v in spo2],
    }


# ---------- activity ----------

def activity_section(con, from_d, to_d):
    slugs = ["steps", "activeEnergy", "basalEnergy", "distanceWalkingRunning", "distanceCycling",
             "distanceSwimming", "exerciseTime", "standHours", "standTime", "flightsClimbed"]
    days = {d.isoformat(): {"date": d.isoformat()} for d in date_range(from_d, to_d)}
    metas = {}
    for slug in slugs:
        m = catalog.BY_SLUG[slug]
        metas[slug] = {"title": m.title_ru, "unit": m.unit, "precision": m.precision}
        mp = _metric_map(con, slug, from_d, to_d)
        for d, row in days.items():
            row[slug] = _num(mp.get(d), 2) if d in mp else None
    # goals from ActivitySummary
    srows = _rows(con, "SELECT * FROM activity_summary WHERE date >= ? AND date <= ?", [from_d, to_d])
    for r in srows:
        d = r["date"].isoformat()
        if d in days:
            days[d]["activeEnergyGoal"] = _num(r["active_energy_goal"], 0)
            days[d]["exerciseGoal"] = _num(r["exercise_goal"], 0)
            days[d]["standGoal"] = _num(r["stand_goal"], 0)
    day_list = [days[k] for k in sorted(days)]
    for row in day_list:
        row.setdefault("activeEnergyGoal", None)
        row.setdefault("exerciseGoal", None)
        row.setdefault("standGoal", None)
    totals = {}
    for slug in slugs:
        vals = [r[slug] for r in day_list if r.get(slug) is not None]
        totals[slug] = _num(sum(vals), 2) if vals else None
    active_days = [r for r in day_list if any(r.get(k) is not None for k in slugs)]
    avg_daily = {k: (_num(sum(r[k] or 0 for r in active_days) / len(active_days), 2) if active_days and any(r.get(k) is not None for r in active_days) else None) for k in slugs}
    weekday_rows = con.execute("""
        SELECT isodow(start_ts) AS wd, avg(v) FROM (
            SELECT start_ts::DATE AS d, any_value(start_ts) AS start_ts, sum(value_num) AS v
            FROM records WHERE slug='steps' AND start_ts >= ? AND start_ts < ? GROUP BY 1
        ) GROUP BY 1 ORDER BY 1
    """, list(_bounds(from_d, to_d))).fetchall()
    names = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"]
    wd_map = {int(r[0]): float(r[1]) for r in weekday_rows if r[1] is not None}
    weekday = [{"day": nm, "value": _num(wd_map.get(i + 1), 0)} for i, nm in enumerate(names)]
    hourly_rows = con.execute("""
        SELECT hour(start_ts) AS h, avg(v) FROM (
            SELECT start_ts::DATE AS d, hour(start_ts) AS hour, start_ts, sum(value_num) AS v
            FROM records WHERE slug='steps' AND start_ts >= ? AND start_ts < ? GROUP BY 1, 2, 3
        ) GROUP BY 1 ORDER BY 1
    """, list(_bounds(from_d, to_d))).fetchall()
    hourly = [{"hour": int(r[0]), "value": _num(r[1], 0)} for r in hourly_rows]
    return {
        "from": from_d.isoformat(), "to": to_d.isoformat(), "days": day_list, "totals": totals,
        "avgDaily": avg_daily, "metas": metas, "weekday": weekday, "hourly": hourly,
    }


# ---------- workouts ----------

def workouts_list(con, from_d, to_d, wtype=None):
    f_dt, t_dt = _bounds(from_d, to_d)
    sql = """SELECT id, title, type, source, start_ts, end_ts, duration_min, distance_km, energy_kcal,
                    avg_hr, max_hr, route_id FROM workouts WHERE start_ts >= ? AND start_ts < ?"""
    params = [f_dt, t_dt]
    if wtype:
        sql += " AND type = ?"
        params.append(wtype)
    sql += " ORDER BY start_ts DESC"
    rows = _rows(con, sql, params)
    items = []
    for r in rows:
        items.append({
            "id": r["id"], "title": r["title"], "type": r["type"], "source": r["source"],
            "start": iso_local(r["start_ts"]), "end": iso_local(r["end_ts"]),
            "durationMin": _num(r["duration_min"], 1), "distanceKm": _num(r["distance_km"], 2),
            "energyKcal": _num(r["energy_kcal"], 0), "avgHeartRate": _num(r["avg_hr"], 0),
            "maxHeartRate": _num(r["max_hr"], 0), "routeAvailable": bool(r["route_id"]),
        })
    types = con.execute("SELECT type, title, count(*) FROM workouts GROUP BY 1, 2 ORDER BY 3 DESC").fetchall()
    return {"workouts": items, "types": [{"type": t[0], "title": t[1], "count": int(t[2])} for t in types]}


def _haversine(lat1, lon1, lat2, lon2):
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(min(1.0, math.sqrt(a)))


def workout_detail(con, wid, settings):
    row = con.execute("""SELECT id, title, type, source, start_ts, end_ts, start_epoch, duration_min, distance_km,
                                energy_kcal, avg_hr, max_hr, min_hr, route_id FROM workouts WHERE id = ?""", [wid]).fetchone()
    if not row:
        raise ApiError(404, "unknown_workout", "Тренировка не найдена")
    hr_rows = con.execute("SELECT start_ts, value_num FROM records WHERE slug='heartRate' AND start_ts >= ? AND start_ts <= ? AND value_num IS NOT NULL ORDER BY start_ts",
                          [row[4], row[5]]).fetchall()
    route = []
    elevation_gain = None
    if row[13]:
        rp = con.execute("SELECT lat, lon, ele, ts, epoch FROM route_points WHERE route_id = ? ORDER BY idx", [row[13]]).fetchall()
        total = 0.0
        prev = None
        gain = 0.0
        prev_ele = None
        for i, (lat, lon, ele, ts, ep) in enumerate(rp):
            if prev:
                total += _haversine(prev[0], prev[1], lat, lon)
            if ele is not None:
                if prev_ele is not None and ele > prev_ele:
                    gain += ele - prev_ele
                prev_ele = ele
            route.append({"lat": round(lat, 6), "lon": round(lon, 6), "ele": _num(ele, 1),
                          "t": iso_local(ts) if ts else None, "distKm": round(total, 3)})
            prev = (lat, lon)
        if route and any(p["ele"] is not None for p in route):
            elevation_gain = round(gain, 1)
        if row[8] is None and total > 0:
            row = list(row)
            row[8] = total
    # HR zones for workout if configured
    hr_max = settings.get("hrMax")
    zone_stats = None
    if hr_max and hr_rows:
        vals = [r[1] for r in hr_rows]
        zone_stats = _zones(vals, [1] * len(vals), float(hr_max))
    pace = None
    if row[8] and row[7]:
        pace = round(row[7] / float(row[8]), 2)
    samples = [{"t": iso_local(t), "v": _num(v, 0)} for t, v in hr_rows]
    hr_series = samples
    if len(samples) > 400:
        step = max(1, len(samples) // 400)
        hr_series = samples[::step] + ([samples[-1]] if samples[-1] is not None else [])
    elev = [{"t": p["t"], "ele": p["ele"], "distKm": p["distKm"]} for p in route if p["ele"] is not None]
    return {
        "id": row[0], "title": row[1], "type": row[2], "source": row[3],
        "start": iso_local(row[4]), "end": iso_local(row[5]),
        "durationMin": _num(row[7], 1), "distanceKm": _num(row[8], 2), "energyKcal": _num(row[9], 0),
        "avgHeartRate": _num(row[10], 0), "maxHeartRate": _num(row[11], 0), "minHeartRate": _num(row[12], 0),
        "paceMinPerKm": pace, "elevationGainM": elevation_gain, "routeAvailable": bool(route),
        "route": route, "elevation": elev, "heartRateSeries": hr_series, "heartRateSamples": len(hr_rows),
        "zoneStats": zone_stats,
    }


# ---------- recovery ----------

def _window_avg(mp, end_day, days):
    vals = []
    start = end_day - timedelta(days=days - 1)
    for d in date_range(start, end_day):
        v = mp.get(d.isoformat())
        if v is not None:
            vals.append(v)
    if not vals:
        return None, 0
    return sum(vals) / len(vals), len(vals)


def _baseline_for_day(mp, end_day, days=28, exclude_last=0):
    end = end_day - timedelta(days=exclude_last)
    start = end - timedelta(days=days - 1)
    vals = [mp[d.isoformat()] for d in date_range(start, end) if d.isoformat() in mp and mp[d.isoformat()] is not None]
    if len(vals) < 10:
        return None
    med = statistics.median(vals)
    mad = statistics.median([abs(v - med) for v in vals])
    if mad == 0:
        std = statistics.pstdev(vals) if len(vals) > 1 else 0
        mad = std / 1.4826 if std else 1e-6
    return med, max(mad, 1e-6)


def _z(cur, base):
    if cur is None or base is None:
        return None
    med, mad = base
    return (cur - med) / mad


def _score_day(day, maps, target):
    hrv7, _ = _window_avg(maps["hrv"], day, 7)
    rhr7, _ = _window_avg(maps["rhr"], day, 7)
    sleep7, sleep_n = _window_avg(maps["sleep"], day, 7)
    temp7, _ = _window_avg(maps["temp"], day, 7)
    load7, _ = _window_avg(maps["load"], day, 7)
    base = {k: _baseline_for_day(maps[k], day, 28, exclude_last=0) for k in ("hrv", "rhr", "sleep", "temp", "load")}
    comps = []
    def add(key, label, cur, base_key, weight, unit):
        z = _z(cur, base[base_key])
        ok = cur is not None and base[base_key] is not None and (base.get("n") is None)
        comps.append({
            "key": key, "label": label, "value": _num(cur, 1), "unit": unit,
            "baselineMedian": _num(base[base_key][0], 1) if base[base_key] else None,
            "z": _num(z, 2) if z is not None else None,
            "weight": weight, "contribution": _num(z * weight, 1) if z is not None else None,
            "available": z is not None,
        })
    add("hrv", "HRV SDNN (7 дн.)", hrv7, "hrv", 12, "ms")
    add("rhr", "Пульс в покое (7 дн.)", rhr7, "rhr", -9, "bpm")
    add("sleep", "Сон (7 дн.)", sleep7, "sleep", 9, "min")
    add("temp", "Температура запястья (7 дн.)", temp7, "temp", -6, "°C")
    add("load", "Нагрузка (7 дн.)", load7, "load", -4, "у.е.")
    required_ok = all(c["available"] for c in comps if c["key"] in ("hrv", "rhr", "sleep"))
    total_z = sum(c["contribution"] for c in comps if c["available"] and c["contribution"] is not None)
    score = min(100.0, max(0.0, 50.0 + total_z)) if required_ok else None
    sleep_balance = None
    if sleep7 is not None and target:
        sleep_balance = min(130.0, max(0.0, 100.0 * sleep7 / target))
    readiness = None
    if score is not None and sleep_balance is not None:
        readiness = min(100.0, max(0.0, 0.5 * score + 0.5 * min(100.0, sleep_balance)))
    return {
        "score": score, "readiness": _num(readiness, 1), "components": comps,
        "sleepBalance": _num(sleep_balance, 1), "load7d": _num(load7, 1),
        "sleep7d": _num(sleep7, 1), "hrv7d": _num(hrv7, 1), "rhr7d": _num(rhr7, 1),
        "requiredOk": required_ok, "hasSleep": sleep7 is not None, "hasHrv": hrv7 is not None,
    }


def compute_recovery(con, to_d, settings, history_days=60):
    target = float(settings.get("sleepTargetMin") or 480)
    start = to_d - timedelta(days=history_days - 1)
    maps = {
        "hrv": _metric_map(con, "hrv", start, to_d, "avg"),
        "rhr": _metric_map(con, "restingHeartRate", start, to_d, "avg"),
        "sleep": _sleep_daily(con, start, to_d),
        "temp": _metric_map(con, "wristTemperature", start, to_d, "avg"),
    }
    load_map, _ = _workout_load(con, start, to_d)
    maps["load"] = load_map
    all_dates = set()
    for k in ("hrv", "rhr", "sleep"):
        all_dates.update(maps[k].keys())
    if not all_dates:
        return {"available": False, "reason": "Нет данных HRV, пульса покоя и сна", "version": "1.0",
                "history": [], "components": [], "score": None}
    latest_day = max(date.fromisoformat(x) for x in all_dates)
    today = _score_day(latest_day, maps, target)
    history = []
    for d in date_range(start, to_d):
        if not any(d.isoformat() in maps[k] for k in ("hrv", "rhr", "sleep")):
            continue
        sc = _score_day(d, maps, target)
        if sc["score"] is not None:
            history.append({"date": d.isoformat(), "score": _num(sc["score"], 1)})
    available = today["score"] is not None
    reason = None
    if not available:
        missing = [c["label"] for c in today["components"] if not c["available"]]
        reason = "Формирование персонального диапазона: недостаточно истории (" + ", ".join(missing) + ", нужно ≥ 10 дней базы и 7 дней наблюдений)"
    trend = None
    if len(history) >= 14:
        recent = [h["score"] for h in history[-7:]]
        past = [h["score"] for h in history[:-7]] or recent
        med = statistics.median(past)
        trend = round(sum(recent) / len(recent) - med, 1)
    contributions_total = sum(c["contribution"] for c in today["components"] if c["available"] and c["contribution"] is not None)
    return {
        "available": available, "reason": reason, "date": latest_day.isoformat(), "score": _num(today["score"], 1),
        "readiness": today["readiness"], "sleepBalance": today["sleepBalance"], "trend": trend,
        "load7d": today["load7d"], "components": today["components"],
        "base": 50.0, "totalContribution": _num(contributions_total, 1),
        "history": history,
        "version": "1.0",
        "formula": "Индекс = clamp(50 + 12·z(HRV7) − 9·z(ПульсПокоя7) + 9·z(Сон7) − 6·z(Темп7) − 4·z(Нагрузка7), 0, 100)",
        "weights": {"hrv": 12, "rhr": -9, "sleep": 9, "temp": -6, "load": -4},
        "minHistory": "28-дневная база (≥ 10 значений), 7-дневное окно, ≥ 5 ночей сна",
        "caveat": "Расчётный индекс SALUS. Не медицинский показатель и не показатель Apple.",
        "settings": {"sleepTargetMin": target},
    }


# ---------- respiratory / body / mobility / environment ----------

def generic_section(con, from_d, to_d, slugs, settings=None):
    metrics = {}
    for slug in slugs:
        try:
            res = get_metric(con, slug, from_d, to_d, "day", None, include_baseline=True)
            if res["series"]:
                metrics[slug] = res
        except ApiError:
            continue
    return {"from": from_d.isoformat(), "to": to_d.isoformat(), "metrics": metrics}


def respiratory_section(con, from_d, to_d, settings):
    data = generic_section(con, from_d, to_d, ["respiratoryRate", "oxygenSaturation"], settings)
    # dots for oxygenSaturation raw measurements (do not interpolate)
    dots = []
    if "oxygenSaturation" in data["metrics"]:
        rows = con.execute("SELECT start_ts, value_num FROM records WHERE slug='oxygenSaturation' AND start_ts >= ? AND start_ts < ? AND value_num IS NOT NULL ORDER BY start_ts",
                           list(_bounds(from_d, to_d))).fetchall()
        dots = [{"t": iso_local(r[0]), "v": _num(r[1], 1)} for r in rows[:1500]]
    data["oxygenDots"] = dots
    data["note"] = "SpO₂ — редкие дискретные измерения; они не интерполируются в непрерывный сигнал."
    rr = data["metrics"].get("respiratoryRate")
    if rr:
        data["respiratoryDistribution"] = _histogram([p["value"] for p in rr["series"] if p["value"] is not None], 12)
    return data


def body_section(con, from_d, to_d, settings):
    data = generic_section(con, from_d, to_d, [
        "bodyMass", "height", "bmi", "bodyFatPercentage", "leanBodyMass", "waistCircumference",
        "bodyTemperature", "wristTemperature",
    ], settings)
    # BMI from height
    try:
        bmi = get_metric(con, "bmi", from_d, to_d, "day", "last", include_baseline=True)
        if bmi["series"]:
            data["metrics"]["bmi"] = bmi
    except ApiError:
        pass
    data["heightLatest"] = None
    if "height" in data["metrics"] and data["metrics"]["height"]["series"]:
        data["heightLatest"] = data["metrics"]["height"]["series"][-1]["value"]
    # measurement history of body mass
    rows = con.execute("SELECT start_ts, value_num, source FROM records WHERE slug='bodyMass' AND start_ts >= ? AND start_ts < ? AND value_num IS NOT NULL ORDER BY start_ts DESC LIMIT 60",
                       list(_bounds(from_d, to_d))).fetchall()
    data["massHistory"] = [{"t": iso_local(r[0]), "value": _num(r[1], 2), "source": r[2]} for r in rows]
    return data


def mobility_section(con, from_d, to_d, settings):
    data = generic_section(con, from_d, to_d, [
        "walkingSpeed", "walkingStepLength", "walkingAsymmetry", "doubleSupport", "walkingSteadiness",
        "stairAscentSpeed", "stairDescentSpeed", "sixMinuteWalk",
    ], settings)
    data["leftRight"] = {}
    wm = data["metrics"].get("walkingAsymmetry")
    if wm and wm["totals"]:
        avg = wm["totals"]["avg"]
        # asymmetric display only if asymmetry measured; split symmetric illustration
        data["leftRight"] = {"asymmetryPct": avg, "symmetricPct": max(0.0, 100 - avg)}
    return data


def environment_section(con, from_d, to_d, settings):
    data = generic_section(con, from_d, to_d, ["environmentalAudio", "headphoneAudio", "timeInDaylight"], settings)
    for slug in ("environmentalAudio", "headphoneAudio"):
        if slug in data["metrics"]:
            raw = [r[0] for r in con.execute("SELECT value_num FROM records WHERE slug=? AND start_ts >= ? AND start_ts < ? AND value_num IS NOT NULL",
                                             [slug, *_bounds(from_d, to_d)]).fetchall()]
            data[slug + "Distribution"] = _histogram(raw, 12)
    return data


# ---------- trends ----------

def trends_section(con, from_d, to_d, settings):
    slugs = ["steps", "restingHeartRate", "hrv", "activeEnergy", "vo2Max", "respiratoryRate", "bodyMass", "walkingSpeed"]
    metrics = {}
    for slug in slugs:
        try:
            res = get_metric(con, slug, from_d, to_d, "day", None, include_baseline=True)
        except ApiError:
            continue
        if not res["series"]:
            continue
        metrics[slug] = res
    sleep_daily = _sleep_daily(con, from_d, to_d)
    if sleep_daily:
        metrics["sleep"] = {
            "slug": "sleep", "title": "Сон", "unit": "min", "agg": "avg", "interval": "day",
            "from": from_d.isoformat(), "to": to_d.isoformat(),
            "series": [{"bucket": d.isoformat(), "value": _num(sleep_daily.get(d.isoformat()), 1),
                        "min": None, "max": None, "count": 1 if d.isoformat() in sleep_daily else 0}
                       for d in date_range(from_d, to_d)],
            "totals": None,
            "baseline": _baseline([{"bucket": k, "value": v, "count": 1} for k, v in sorted(sleep_daily.items())]),
        }
    pf, pt = _period_prev(from_d, to_d)
    comparison = []
    for slug, res in metrics.items():
        cur_vals = [p["value"] for p in res["series"] if p.get("value") is not None and p.get("count", 1) > 0]
        if not cur_vals:
            continue
        if slug == "sleep":
            prev_vals = list(_sleep_daily(con, pf, pt).values())
        else:
            prev_vals = [p["value"] for p in get_metric(con, slug, pf, pt, "day", None)["series"] if p.get("value") is not None and p.get("count", 1) > 0]
        if not prev_vals:
            comparison.append({"slug": slug, "title": res["title"], "unit": res["unit"], "current": _num(sum(cur_vals) / len(cur_vals), 2), "previous": None, "deltaPct": None})
            continue
        c = sum(cur_vals) / len(cur_vals)
        p = sum(prev_vals) / len(prev_vals)
        comparison.append({"slug": slug, "title": res["title"], "unit": res["unit"], "current": _num(c, 2),
                           "previous": _num(p, 2), "deltaPct": round((c - p) / p * 100, 1) if p else None})
    return {"from": from_d.isoformat(), "to": to_d.isoformat(), "metrics": metrics, "comparison": comparison,
            "previous": {"from": pf.isoformat(), "to": pt.isoformat()}}


# ---------- correlations ----------

def _pearson(points):
    n = len(points)
    if n < 3:
        return None
    xs = [p[0] for p in points]
    ys = [p[1] for p in points]
    mx = sum(xs) / n
    my = sum(ys) / n
    num = sum((x - mx) * (y - my) for x, y in points)
    dx = math.sqrt(sum((x - mx) ** 2 for x in xs))
    dy = math.sqrt(sum((y - my) ** 2 for y in ys))
    if dx == 0 or dy == 0:
        return None
    return num / (dx * dy)


def correlations_section(con, from_d, to_d, settings):
    start = from_d - timedelta(days=7)
    load_map, _ = _workout_load(con, start, to_d)
    sleep_daily = _sleep_daily(con, start, to_d)
    bedtime_map = {}
    for r in con.execute("SELECT date, bedtime FROM sleep_nights WHERE date >= ? AND date <= ? AND total_asleep_min > 0", [start, to_d]).fetchall():
        bt = r[1]
        minutes = bt.hour * 60 + bt.minute
        if minutes < 12 * 60:
            minutes += 24 * 60
        bedtime_map[r[0].isoformat()] = minutes - 21 * 60  # minutes after 21:00
    maps = {
        "sleep": sleep_daily,
        "hrv": _metric_map(con, "hrv", start, to_d, "avg"),
        "steps": _metric_map(con, "steps", start, to_d, "sum"),
        "rhr": _metric_map(con, "restingHeartRate", start, to_d, "avg"),
        "load": load_map,
        "bedtime": bedtime_map,
        "daylight": _metric_map(con, "timeInDaylight", start, to_d, "sum"),
        "caffeine": _metric_map(con, "dietaryCaffeine", start, to_d, "sum"),
    }
    defs = [
        ("sleep", "hrv", "Сон и HRV", 0, "Более длительный сон и HRV в один и тот же день."),
        ("steps", "sleep", "Активность и сон", 0, "Шаги и продолжительность сна в одну ночь."),
        ("load", "rhr", "Нагрузка и пульс в покое", 1, "Нагрузка предыдущего дня и пульс в покое следующего утра."),
        ("bedtime", "sleep", "Время засыпания и сон", 0, "Время засыпания (мин после 21:00) и длительность сна."),
        ("daylight", "sleep", "Дневной свет и сон", 0, "Минуты при дневном свете и сон следующей ночи."),
        ("caffeine", "sleep", "Кофеин и сон", 0, "Кофеин и продолжительность сна в тот же день."),
    ]
    out = []
    for a, b, title, lag, note in defs:
        ma, mb = maps.get(a) or {}, maps.get(b) or {}
        points = []
        dates = sorted(set(ma) & set(mb))
        for d in dates:
            if d < from_d.isoformat():
                continue
            dd = date.fromisoformat(d)
            if lag:
                dd2 = dd + timedelta(days=lag)
                vb = mb.get(dd2.isoformat())
                if vb is None:
                    continue
            else:
                vb = mb.get(d)
            va = ma.get(d)
            if va is None or vb is None:
                continue
            points.append([round(va, 2), round(vb, 2), d])
        r = _pearson([(p[0], p[1]) for p in points]) if len(points) >= 14 else None
        avail = r is not None
        out.append({
            "id": f"{a}-{b}", "a": a, "b": b, "title": title, "lagDays": lag,
            "r": _num(r, 3) if r is not None else None, "n": len(points), "minN": 14,
            "available": avail, "points": points[-300:],
            "method": "Pearson r, дневные агрегаты; лаг " + (f"{lag} дн." if lag else "0 дн."),
            "period": {"from": from_d.isoformat(), "to": to_d.isoformat()},
            "caveat": "Корреляция не означает причинно-следственную связь.",
            "note": note,
            "reason": None if avail else ("Недостаточно общих дней (нужно ≥ 14)" if len(points) < 14 else "Нет вариации значений"),
            "strength": ("сильная" if r is not None and abs(r) >= 0.6 else "умеренная" if r is not None and abs(r) >= 0.3 else "слабая") if r is not None else None,
        })
    return {"from": from_d.isoformat(), "to": to_d.isoformat(), "pairs": out}


# ---------- timeline ----------

def timeline_section(con, from_d, to_d):
    events = []
    f_dt, t_dt = _bounds(from_d, to_d)
    for r in con.execute("SELECT id, title, start_ts, duration_min, distance_km FROM workouts WHERE start_ts >= ? AND start_ts < ? ORDER BY start_ts DESC LIMIT 120", [f_dt, t_dt]).fetchall():
        events.append({"ts": iso_local(r[2]), "kind": "workout", "title": r[1],
                       "subtitle": f"{(_num(r[3],0) or 0):.0f} мин" + (f" · {_num(r[4],2):.2f} км" if r[4] else ""),
                       "ref": r[0], "href": f"/workouts/{r[0]}?from={from_d.isoformat()}&to={to_d.isoformat()}"})
    for r in con.execute("SELECT date, bedtime, wake_ts, total_asleep_min, efficiency_pct FROM sleep_nights WHERE date >= ? AND date <= ? ORDER BY date DESC LIMIT 120", [from_d, to_d]).fetchall():
        events.append({"ts": iso_local(r[1]), "kind": "sleep", "title": "Ночь сна",
                       "subtitle": f"{int((r[3] or 0)//60)} ч {int((r[3] or 0)%60):02d} мин · эффективность {(_num(r[4],0) or 0):.0f}%",
                       "ref": r[0].isoformat(), "href": f"/sleep?from={from_d.isoformat()}&to={to_d.isoformat()}"})
    for slug, title, unit, nd in [("bodyMass", "Взвешивание", "kg", 1), ("restingHeartRate", "Пульс в покое", "bpm", 0), ("hrv", "HRV SDNN", "ms", 1)]:
        for r in con.execute("SELECT start_ts, value_num FROM records WHERE slug=? AND start_ts >= ? AND start_ts < ? AND value_num IS NOT NULL ORDER BY start_ts DESC LIMIT 60", [slug, f_dt, t_dt]).fetchall():
            events.append({"ts": iso_local(r[0]), "kind": "measurement", "title": title,
                           "subtitle": f"{r[1]:.{nd}f} {unit}", "ref": None, "href": None})
    for r in con.execute("SELECT start_ts, value_text FROM records WHERE slug='sleepAnalysis' AND start_ts >= ? AND start_ts < ? LIMIT 0", [f_dt, t_dt]).fetchall():
        pass
    events.sort(key=lambda e: e["ts"] or "", reverse=True)
    return {"from": from_d.isoformat(), "to": to_d.isoformat(), "events": events[:250]}


# ---------- report ----------

def report_section(con, from_d, to_d, settings):
    ov = overview(con, from_d, to_d, settings)
    sl = sleep_section(con, from_d, to_d, settings)
    wl = workouts_list(con, from_d, to_d)
    tr = trends_section(con, from_d, to_d, settings)
    # daily table for report
    pf, pt = _period_prev(from_d, to_d)
    return {
        "from": from_d.isoformat(), "to": to_d.isoformat(), "generatedAt": iso_local(datetime.now(config.TZ).replace(tzinfo=None)),
        "title": "Physiological Report",
        "edition": f"{from_d.strftime('%d.%m.%Y')} — {to_d.strftime('%d.%m.%Y')}",
        "overview": ov, "sleep": sl, "workouts": wl, "trends": tr,
        "previous": {"from": pf.isoformat(), "to": pt.isoformat()},
        "disclaimer": "SALUS — локальный аналитический инструмент. Отчёт не является медицинским заключением.",
    }


# ---------- raw records ----------

def records_page(con, slug, from_d, to_d, limit=100, cursor=None):
    if not slug:
        raise ApiError(400, "missing_type", "Нужен параметр type")
    m = catalog.BY_SLUG.get(slug) or catalog.BY_HK.get(slug)
    if m is None and slug != "sleepAnalysis":
        raise ApiError(404, "unknown_type", f"Неизвестный тип: {slug}")
    slug_eff = m.slug if m else slug
    limit = max(1, min(200, int(limit)))
    offset = 0
    if cursor:
        try:
            offset = int(cursor)
        except ValueError:
            raise ApiError(400, "invalid_cursor", "Некорректный курсор")
    f_dt, t_dt = _bounds(from_d, to_d)
    rows = con.execute("""
        SELECT id, type, slug, source, unit, raw_unit, start_ts, end_ts, value_num, value_text
        FROM records WHERE slug = ? AND start_ts >= ? AND start_ts < ?
        ORDER BY start_ts DESC, id DESC LIMIT ? OFFSET ?
    """, [slug_eff, f_dt, t_dt, limit + 1, offset]).fetchall()
    has_more = len(rows) > limit
    rows = rows[:limit]
    items = []
    for r in rows:
        items.append({
            "id": int(r[0]), "type": r[1], "source": r[3], "unit": r[4], "rawUnit": r[5],
            "start": iso_local(r[6]), "end": iso_local(r[7]),
            "value": _num(r[8], 4) if r[8] is not None else r[9],
            "rawValue": _num(r[8], 4) if r[8] is not None else r[9],
        })
    return {"items": items, "nextCursor": str(offset + limit) if has_more else None}


def type_meta(identifier):
    m = catalog.BY_SLUG.get(identifier) or catalog.BY_HK.get(identifier)
    return m.slug if m else identifier
