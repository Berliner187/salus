"""SALUS Physiological State Engine v2.0 (deterministic analytical layer, no rendering)."""
import math
import statistics
from collections import defaultdict
from datetime import date, datetime, time, timedelta

from . import analytics, catalog, config
from .timeutil import date_range

ENGINE_VERSION = "2.0"
BASE_DAYS = 28
BASE_MIN_POINTS = 8
ANALYSIS_DAYS = 7
HISTORY_DAYS = 160


def _r(v, nd=2):
    if v is None:
        return None
    try:
        return round(float(v), nd)
    except (TypeError, ValueError):
        return None


def fmt_num(v, nd=0):
    if v is None:
        return "—"
    return f"{float(v):.{nd}f}".replace(".", ",")


def fmt_signed(v, nd=2):
    if v is None:
        return "—"
    s = f"{abs(float(v)):.{nd}f}".replace(".", ",")
    return ("+" if float(v) >= 0 else "−") + s


def _mean(vals):
    vals = [v for v in vals if v is not None]
    return sum(vals) / len(vals) if vals else None


def _median(vals):
    vals = [v for v in vals if v is not None]
    return statistics.median(vals) if vals else None


def _sd(vals):
    vals = [v for v in vals if v is not None]
    return statistics.pstdev(vals) if len(vals) > 1 else None


def _mad(vals):
    vals = [v for v in vals if v is not None]
    if not vals:
        return None
    m = statistics.median(vals)
    mad = statistics.median([abs(v - m) for v in vals])
    if mad == 0 and len(vals) > 1:
        sd = statistics.pstdev(vals)
        mad = sd / 1.4826 if sd else 0
    return max(mad, 1e-9)


def _slope_per30(days_values):
    pts = [(i, v) for i, (d, v) in enumerate(days_values) if v is not None]
    if len(pts) < 3:
        return None
    n = len(pts)
    mx = sum(p[0] for p in pts) / n
    my = sum(p[1] for p in pts) / n
    den = sum((p[0] - mx) ** 2 for p in pts)
    if den == 0:
        return None
    b = sum((p[0] - mx) * (p[1] - my) for p in pts) / den
    return b * 30.0


def _pearson(points):
    pts = [(x, y) for x, y in points if x is not None and y is not None]
    n = len(pts)
    if n < 3:
        return None
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    mx, my = sum(xs) / n, sum(ys) / n
    num = sum((x - mx) * (y - my) for x, y in pts)
    dx = math.sqrt(sum((x - mx) ** 2 for x in xs))
    dy = math.sqrt(sum((y - my) ** 2 for y in ys))
    if dx == 0 or dy == 0:
        return None
    return num / (dx * dy)


def _win_vals(mp, s, e):
    return [mp.get(d.isoformat()) for d in date_range(s, e) if mp.get(d.isoformat()) is not None]


def _base(mp, ws, days=BASE_DAYS, min_points=BASE_MIN_POINTS):
    """Baseline strictly BEFORE the evaluated window (ends at ws - 1 day)."""
    bs, be = ws - timedelta(days=days), ws - timedelta(days=1)
    vals = _win_vals(mp, bs, be)
    if len(vals) < min_points:
        return None
    med = statistics.median(vals)
    mad = _mad(vals)
    return {"median": med, "mad": mad, "low": med - 1.4826 * mad, "high": med + 1.4826 * mad, "n": len(vals)}


def window_stat(mp, ws, we, days=BASE_DAYS, min_points=BASE_MIN_POINTS):
    vals = _win_vals(mp, ws, we)
    if not vals:
        return {"available": False, "reason": "нет измерений в окне"}
    cur = sum(vals) / len(vals)
    base = _base(mp, ws, days, min_points)
    out = {"value": cur, "n": len(vals), "available": True, "baseline": None, "z": None, "reason": None}
    if base:
        out["baseline"] = {"median": _r(base["median"]), "low": _r(base["low"]), "high": _r(base["high"]), "n": base["n"]}
        out["z"] = _r((cur - base["median"]) / (1.4826 * base["mad"]))
    else:
        out["reason"] = "недостаточно базовой истории (нужно ≥ %d значений за %d дн. до окна)" % (min_points, days)
    return out


def _series(mp, s, e):
    return [{"bucket": d.isoformat(), "value": _r(mp.get(d.isoformat()), 3)} for d in date_range(s, e)]


def _daily_z(mp, s, e, lookback=BASE_DAYS, min_points=BASE_MIN_POINTS):
    out = {}
    for d in date_range(s, e):
        key = d.isoformat()
        v = mp.get(key)
        if v is None:
            out[key] = None
            continue
        base = _base(mp, d, lookback, min_points)
        out[key] = _r((v - base["median"]) / (1.4826 * base["mad"])) if base else None
    return out


def _streak(mp, zmap, threshold, sign, end_d):
    n = 0
    d = end_d
    while True:
        key = d.isoformat()
        z = zmap.get(key)
        if mp.get(key) is None or z is None or sign * z < threshold:
            break
        n += 1
        d -= timedelta(days=1)
    return n


def _var_stat(mp, ws, we, days=BASE_DAYS, min_points=5):
    vals = _win_vals(mp, ws, we)
    if len(vals) < min_points:
        return {"available": False, "reason": "мало значений для оценки изменчивости"}
    mean = sum(vals) / len(vals)
    cur_cv = (statistics.pstdev(vals) / mean * 100.0) if mean else None
    base = _base(mp, ws, days, min_points)
    base_cv = None
    if base:
        bv = _win_vals(mp, ws - timedelta(days=days), ws - timedelta(days=1))
        bm = sum(bv) / len(bv) if bv else None
        base_cv = statistics.pstdev(bv) / bm * 100.0 if bm else None
    ratio = (cur_cv / base_cv) if cur_cv is not None and base_cv not in (None, 0) else None
    return {"available": True, "cur_cv": _r(cur_cv, 1), "base_cv": _r(base_cv, 1), "ratio": _r(ratio, 2), "n": len(vals)}


def _analysis_window(from_d, to_d):
    return max(from_d, to_d - timedelta(days=ANALYSIS_DAYS - 1)), to_d


def daily_features(con, hist_start, to_d):
    feats = {"_from": hist_start, "_to": to_d}
    specs = [
        ("hrv", "hrv", "avg"), ("rhr", "restingHeartRate", "avg"), ("resp", "respiratoryRate", "avg"),
        ("steps", "steps", "sum"), ("active", "activeEnergy", "sum"), ("vo2", "vo2Max", "last"),
        ("temp", "wristTemperature", "avg"), ("spo2", "oxygenSaturation", "avg"),
        ("hr", "heartRate", "avg"), ("walkingHR", "walkingHeartRateAverage", "avg"),
        ("daylight", "timeInDaylight", "sum"),
    ]
    for key, slug, agg in specs:
        try:
            m = analytics.get_metric(con, slug, hist_start, to_d, "day", agg)
            feats[key] = {p["bucket"]: p["value"] for p in m["series"] if p.get("value") is not None and p.get("count", 1) > 0}
        except Exception:
            feats[key] = {}
    feats["sleep"] = analytics._sleep_daily(con, hist_start, to_d)
    feats["load"], feats["workout_min"] = analytics._workout_load(con, hist_start, to_d)
    for k in ("sleep_mid", "sleep_bed", "sleep_wake", "sleep_frag", "sleep_eff"):
        feats[k] = {}
    rows = con.execute(
        "SELECT date, bedtime, wake_ts, awake_min, inbed_min, efficiency_pct FROM sleep_nights WHERE date >= ? AND date <= ? AND total_asleep_min > 0",
        [hist_start, to_d],
    ).fetchall()
    for d, bed, wake, awake, inbed, eff in rows:
        if bed is None or wake is None:
            continue
        mid = bed + (wake - bed) / 2
        key = d.isoformat()
        # Clock times are stored as minutes since noon (0 = 12:00, 720 = 00:00,
        # 780 = 01:00). This removes the midnight wrap-around so that means, SD
        # and shifts are not distorted by 23:xx vs 00:xx sharing one scale.
        mid_min = mid.hour * 60 + mid.minute + mid.second / 60.0
        feats["sleep_mid"][key] = (mid_min - 720) % 1440
        bm = bed.hour * 60 + bed.minute
        wm = wake.hour * 60 + wake.minute
        feats["sleep_bed"][key] = (bm - 720) % 1440
        feats["sleep_wake"][key] = (wm - 720) % 1440
        if inbed:
            feats["sleep_frag"][key] = (awake or 0) / inbed * 100.0
        if eff is not None:
            feats["sleep_eff"][key] = float(eff)
    return feats


def _clock_from_noon(v):
    return None if v is None else (float(v) + 720.0) % 1440.0


def _ev(feats, key, label, unit, ws, we, nd=1, kind="num", min_points=BASE_MIN_POINTS):
    mp = feats.get(key, {})
    st = window_stat(mp, ws, we, min_points=min_points)
    value = _r(st["value"], nd) if st.get("value") is not None else None
    baseline = st.get("baseline")
    series = _series(mp, we - timedelta(days=13), we)
    if kind == "clock":
        value = _r(_clock_from_noon(value), 0) if value is not None else None
        if baseline:
            baseline = {
                "median": _r(_clock_from_noon(baseline["median"]), 0),
                "low": _r(_clock_from_noon(baseline["low"]), 0),
                "high": _r(_clock_from_noon(baseline["high"]), 0),
                "n": baseline.get("n"),
            }
        series = [{"bucket": p["bucket"], "value": _r(_clock_from_noon(p["value"]), 0) if p["value"] is not None else None} for p in series]
    row = {
        "key": key, "label": label, "unit": unit, "kind": kind,
        "value": value,
        "z": st.get("z"), "available": bool(st["available"] and st.get("z") is not None),
        "baseline": baseline, "reason": st.get("reason"),
        "series": series,
    }
    return row


def _clock_diff(cur, base):
    """Shortest signed difference between two clock times (minutes)."""
    if cur is None or base is None:
        return None
    return ((cur - base + 720) % 1440) - 720


# ---------------- domains ----------------
def _band_from_scores(scores):
    """Personal range for the recovery index: median ± 1.4826·MAD.

    Min–max was misleading (one extreme historical day stretched the range to
    19.7–93.9 and made a score of 31 look «normal»); median ± MAD is the same
    robust rule used for every other baseline and reports the sample size.
    """
    vals = [s for s in scores if s is not None]
    if len(vals) < 3:
        return None
    med = statistics.median(vals)
    mad = _mad(vals)
    return {
        "median": _r(med, 1),
        "low": _r(max(0.0, med - 1.4826 * mad), 1),
        "high": _r(min(100.0, med + 1.4826 * mad), 1),
        "n": len(vals),
        "mad": _r(mad, 2),
        "method": "median ± 1.4826·MAD по истории индекса",
    }


def _dir_word(z, up="выше обычного", down="ниже обычного", stable="в пределах обычного", thr=0.4):
    if z is None:
        return "нет базы для сравнения"
    if z <= -thr:
        return down
    if z >= thr:
        return up
    return stable


def _domain(key, title, value, unit, direction, direction_text, z, duration, baseline, components, availability, level1, method, kind="num", **extra):
    row = {
        "key": key, "title": title, "value": value, "unit": unit, "kind": kind,
        "direction": direction, "directionText": direction_text, "deviationZ": z,
        "durationDays": duration, "baseline": baseline,
        "components": components, "availability": availability, "level1": level1, "method": method,
    }
    row.update(extra)
    return row


def _comp(ev, key, title=None, unit=None):
    return {
        "key": key, "title": title or ev.get("label", key), "value": ev.get("value"),
        "unit": unit or ev.get("unit", ""), "z": ev.get("z"), "available": bool(ev.get("available")),
        "baseline": ev.get("baseline"),
    }


def build_domains(feats, EV, streaks, rec, var_stats, settings, from_d, to_d, ws, we):
    domains = []
    hrv, rhr, sleep, load, steps, resp, temp, spo2 = EV["hrv"], EV["rhr"], EV["sleep"], EV["load"], EV["steps"], EV["resp"], EV["temp"], EV["spo2"]
    ev_mid, ev_eff, ev_wake = EV["midpoint"], EV["sleep_eff"], EV["wake"]

    def fav_mean(pairs):
        vals = [v for v in pairs if v is not None]
        return sum(vals) / len(vals) if vals else None

    # Recovery
    rec_components = [_comp(hrv, "hrv"), _comp(rhr, "rhr"), _comp(sleep, "sleep"), _comp(load, "load"), _comp(temp, "temp")]
    favor = fav_mean([hrv["z"], -rhr["z"] if rhr["z"] is not None else None, sleep["z"], -temp["z"] if temp["z"] is not None else None])
    rec_score = _r(rec.get("score"), 0)
    rec_band = _band_from_scores([h.get("score") for h in rec.get("history", [])])
    # Direction is derived from the recovery index itself (same scale as the
    # displayed value), not from an equally weighted average of components that
    # ignored the index weights. This removes the mismatch where 31/100 was
    # labelled «в пределах обычного» next to a high end of the personal range.
    rec_z = None
    if rec_band and rec_score is not None and rec_band.get("mad"):
        rec_z = _r((rec_score - rec_band["median"]) / (1.4826 * rec_band["mad"]))
    elif favor is not None:
        rec_z = _r(favor)
    if rec_z is None:
        direction, dtext = "unknown", "недостаточно данных"
    elif rec_z <= -0.4:
        direction, dtext = "down", "ниже привычного"
    elif rec_z >= 0.4:
        direction, dtext = "up", "выше привычного"
    else:
        direction, dtext = "stable", "в пределах обычного"
    rec_avail = bool(rec.get("available") or sum(1 for c in rec_components if c["available"]) >= 2)
    domains.append(_domain(
        "recovery", "Восстановление", rec_score, "/100", direction, dtext,
        rec_z, max(streaks["hrv_low"], streaks["rhr_high"], streaks["sleep_low"]),
        rec_band,
        rec_components, rec_avail,
        f"Индекс восстановления {rec_score if rec_score is not None else '—'}/100 — {dtext} относительно вашей истории; основан на HRV, пульсе покоя, сне, температуре и нагрузке.",
        "Направление и z — положение индекса восстановления относительно медианы его истории ± 1.4826·MAD. Индекс — экспериментальный (SALUS v1.0), не медицинский показатель.",
        favorZ=_r(favor),
        baselineMethod=(rec_band or {}).get("method"),
    ))

    # Cardiovascular
    # The displayed value is resting heart rate (75 bpm), while the domain
    # direction is a composite of HRV and inverted resting HR. Previously the
    # domain showed RHR z (+0.26) together with «ниже привычного» computed from
    # the composite — a direct contradiction. Now the composite direction is
    # labelled as such, and the primary value carries its own direction/z.
    cardio_comps = [_comp(hrv, "hrv"), _comp(rhr, "rhr"), _comp(EV["walkingHR"], "walkingHR"), _comp(EV["vo2"], "vo2")]
    favor_cv = fav_mean([hrv["z"], -rhr["z"] if rhr["z"] is not None else None])
    if favor_cv is None:
        dcv, tcv = "unknown", "недостаточно данных"
    elif favor_cv <= -0.4:
        dcv, tcv = "down", "ниже привычного (составная оценка HRV и пульса)"
    elif favor_cv >= 0.4:
        dcv, tcv = "up", "выше привычного (составная оценка HRV и пульса)"
    else:
        dcv, tcv = "stable", "в пределах обычного (составная оценка HRV и пульса)"
    rhr_word = _dir_word(rhr["z"], "выше обычного", "ниже обычного", "в пределах обычного")
    hrv_word = _dir_word(hrv["z"], "выше обычного", "ниже обычного", "в пределах обычного")
    cv_level1 = (
        f"Пульс в покое {fmt_num(rhr['value'], 0)} bpm — {rhr_word}"
        f" (z {fmt_signed(rhr['z'])}); HRV {fmt_num(hrv['value'], 1)} мс — {hrv_word} (z {fmt_signed(hrv['z'])}). "
        f"Составная оценка сердечного состояния: {('ниже привычного' if dcv == 'down' else 'выше привычного' if dcv == 'up' else 'в пределах обычного' if dcv == 'stable' else 'недостаточно данных')}."
    )
    domains.append(_domain(
        "cardiovascular", "Сердечно-сосудистая", rhr["value"], "bpm", dcv, tcv, _r(favor_cv),
        max(streaks["rhr_high"], streaks["hrv_low"]), rhr["baseline"],
        cardio_comps, bool(hrv["available"] or rhr["available"]),
        cv_level1,
        "Отклонения: z 7-дневного среднего от медианы 28-дневной базы до окна; масштаб 1.4826·MAD. Направление домена — составное (z HRV и −z пульса покоя); z пульса покоя показан отдельно (valueZ).",
        valueZ=rhr["z"],
        valueDirectionText=rhr_word,
        directionScope="composite",
        valueLabel="Пульс в покое",
    ))

    # Sleep
    sleep_comps = [_comp(sleep, "sleep"), _comp(ev_eff, "sleep_eff"), _comp(ev_mid, "midpoint")]
    if not sleep["available"]:
        ds, ts = "unknown", "недостаточно данных"
    elif sleep["z"] <= -0.4:
        ds, ts = "down", "короче обычного"
    elif sleep["z"] >= 0.4:
        ds, ts = "up", "длиннее обычного"
    else:
        ds, ts = "stable", "как обычно"
    domains.append(_domain(
        "sleep", "Сон", sleep["value"], "мин", ds, ts, sleep["z"], max(streaks["sleep_low"], streaks["sleep_high"]),
        sleep["baseline"], sleep_comps, sleep["available"],
        "Продолжительность сна за последние 7 дней в сравнении с вашей персональной нормой.",
        "Сон — средняя суммарная длительность ночей с данными; источник выбирается по наиболее детальным стадиям.",
    ))

    # Load
    primary_load = load if load["available"] else steps
    load_z = fav_mean([load["z"], steps["z"]])
    if load_z is None:
        dl, tl = "unknown", "недостаточно данных"
    elif load_z <= -0.4:
        dl, tl = "down", "ниже обычного"
    elif load_z >= 0.4:
        dl, tl = "up", "выше обычного"
    else:
        dl, tl = "stable", "как обычно"
    domains.append(_domain(
        "load", "Нагрузка", primary_load["value"], primary_load["unit"], dl, tl, _r(load_z),
        max(streaks["steps_high"], streaks["load_high"]), primary_load["baseline"],
        [_comp(load, "load"), _comp(steps, "steps"), _comp(EV["workout_min"], "workout_min")],
        bool(load["available"] or steps["available"]),
        "Физическая нагрузка за последние 7 дней относительно вашего обычного уровня.",
        "Нагрузка тренировок = Σ (минуты × средний пульс / 100); при её отсутствии используется шаги. Направление — среднее z нагрузки и шагов.",
    ))

    # Regularity
    # sleep_mid is stored as minutes since noon, so SD/shift are computed on an
    # unwrapped scale (23:30 and 00:30 are 60 minutes apart, not 23 hours).
    mid_vals = _win_vals(feats["sleep_mid"], ws, we)
    base_vals = _win_vals(feats["sleep_mid"], ws - timedelta(days=BASE_DAYS), ws - timedelta(days=1))
    mid_base = _base(feats["sleep_mid"], ws)
    mid_sd = _sd(mid_vals)
    base_sd = _sd(base_vals) if mid_base else None
    shift = None
    if mid_vals and mid_base:
        shift = (sum(mid_vals) / len(mid_vals)) - mid_base["median"]
    reg_avail = len(mid_vals) >= 3 and mid_base is not None and base_sd is not None
    if not reg_avail:
        dr, tr = "unknown", "недостаточно данных"
    elif mid_sd is not None and base_sd and mid_sd > base_sd * 1.25:
        dr, tr = "down", "менее регулярно (разброс вырос)"
    elif shift is not None and abs(shift) >= 30:
        dr, tr = "down", "режим сна сместился"
    else:
        dr, tr = "stable", "регулярно"
    reg_z = _r((mid_sd / base_sd - 1) if (mid_sd is not None and base_sd) else None)
    reg_note = (
        f"Разброс середины сна {fmt_num(mid_sd, 0)} мин при обычном {fmt_num(base_sd, 0)} мин "
        f"(база {len(base_vals)} ночей); сдвиг {fmt_signed(shift, 0)} мин."
        if reg_avail else "Недостаточно ночей для оценки регулярности: нужно ≥ 3 ночей в окне и ≥ 8 в базе."
    )
    domains.append(_domain(
        "regularity", "Регулярность", _r(mid_sd, 0), "мин", dr, tr,
        reg_z, None,
        ({"median": _r(base_sd, 0), "low": 0, "high": _r(base_sd * 1.25, 0), "n": len(base_vals), "unit": "мин SD"} if base_sd else None),
        [
            {"key": "midpoint_sd", "title": "Разброс середины сна", "value": _r(mid_sd, 0), "unit": "мин", "z": reg_z, "available": reg_avail},
            {"key": "midpoint_shift", "title": "Сдвиг середины сна", "value": _r(shift, 0), "unit": "мин", "z": None, "available": shift is not None},
            {"key": "sleep_cv", "title": "Вариативность длительности сна", "value": var_stats["sleep"].get("cur_cv"), "unit": "% CV", "z": None, "available": var_stats["sleep"]["available"]},
        ],
        reg_avail,
        reg_note,
        "Разброс — стандартное отклонение середины интервала сна за 7 дней по круговой шкале (минуты от полудня, переход через полночь не разрывает шкалу); сдвиг — разница среднего с медианой 28-дневной базы.",
    ))

    # Stability
    hv, rv, sv = var_stats["hrv"], var_stats["rhr"], var_stats["sleep"]
    stab_avail = bool(hv["available"] or rv["available"])
    ratio_h = hv.get("ratio") if hv["available"] else None
    ratio_r = rv.get("ratio") if rv["available"] else None
    ratios = [x for x in (ratio_h, ratio_r) if x is not None]
    ratio_avg = sum(ratios) / len(ratios) if ratios else None
    if not stab_avail:
        dsta, tsta = "unknown", "недостаточно данных"
    elif ratio_avg is not None and ratio_avg > 1.25:
        dsta, tsta = "down", "менее стабильно"
    elif ratio_avg is not None and ratio_avg < 0.8:
        dsta, tsta = "up", "стабильнее обычного"
    else:
        dsta, tsta = "stable", "стабильно"
    domains.append(_domain(
        "stability", "Стабильность", hv.get("cur_cv") if hv["available"] else rv.get("cur_cv"), "% CV", dsta, tsta,
        _r(ratio_avg), None,
        None,
        [
            {"key": "hrv_cv", "title": "Вариативность HRV (CV)", "value": hv.get("cur_cv"), "unit": "%", "z": None, "available": hv["available"], "ratio": ratio_h},
            {"key": "rhr_cv", "title": "Вариативность пульса покоя (CV)", "value": rv.get("cur_cv"), "unit": "%", "z": None, "available": rv["available"], "ratio": ratio_r},
            {"key": "sleep_cv", "title": "Вариативность сна (CV)", "value": sv.get("cur_cv"), "unit": "%", "z": None, "available": sv["available"], "ratio": sv.get("ratio")},
        ],
        stab_avail,
        "Насколько ровными остаются HRV и пульс покоя по сравнению с вашей прошлой неделей.",
        "CV = стандартное отклонение / среднее × 100 за окно (последние 7 дней выбранного периода); сравнение — с 28-дневной базой до окна.",
    ))

    # Respiratory
    resp_comps = [_comp(resp, "resp"), _comp(temp, "temp"), _comp(spo2, "spo2")]
    if not resp["available"]:
        dresp, tresp = "unknown", "недостаточно данных"
    elif resp["z"] <= -0.4:
        dresp, tresp = "down", "ниже обычного"
    elif resp["z"] >= 0.4:
        dresp, tresp = "up", "выше обычного"
    else:
        dresp, tresp = "stable", "как обычно"
    domains.append(_domain(
        "respiratory", "Дыхание", resp["value"], "br/min", dresp, tresp, resp["z"],
        max(streaks["resp_high"], streaks["resp_low"]), resp["baseline"], resp_comps, bool(resp["available"] or spo2["available"]),
        "Частота дыхания, температура запястья и SpO₂ относительно вашего обычного уровня.",
        "Дыхание — среднее за ночь/день; SpO₂ и температура оцениваются отдельно, без интерполяции.",
    ))
    return domains


# ---------------- hypothetical layer: analogs / hypotheses ----------------
LEVEL_LABEL = {
    "insufficient": "Недостаточно данных",
    "preliminary": "Предварительное наблюдение",
    "sustained": "Устойчивое наблюдение",
    "repeated": "Повторяющаяся историческая закономерность",
    "none": "Признаки не выявлены",
}
LEVEL_RANK = {"repeated": 4, "sustained": 3, "preliminary": 2, "insufficient": 1, "none": 0}
ANALOG_DIMS = ["hrv", "rhr", "sleep", "steps", "resp"]
ANALOG_LABELS = {"hrv": "HRV", "rhr": "Пульс в покое", "sleep": "Сон", "steps": "Шаги", "resp": "Дыхание"}


def historical_analogs(feats, z_maps, from_d, to_d, ws, we):
    """Compare current multi-day signature (z-scores) with earlier non-overlapping windows."""
    L = (we - ws).days + 1
    cur = {}
    for k in ANALOG_DIMS:
        vals = [z_maps[k].get(d.isoformat()) for d in date_range(ws, we) if z_maps[k].get(d.isoformat()) is not None]
        if len(vals) >= 3:
            cur[k] = sum(vals) / len(vals)
    if len(cur) < 3:
        return {"available": False, "reason": "Недостаточно сигналов для сравнения исторических эпизодов", "items": [], "dims": list(cur), "windowDays": L}
    hist_from = max(date.fromisoformat(min(z_maps["hrv"].keys())) + timedelta(days=L - 1), from_d - timedelta(days=120))
    cand_end = from_d - timedelta(days=2)
    found = []
    while cand_end - timedelta(days=L - 1) >= hist_from:
        cws, cwe = cand_end - timedelta(days=L - 1), cand_end
        cand = {}
        for k in cur:
            vals = [z_maps[k].get(d.isoformat()) for d in date_range(cws, cwe) if z_maps[k].get(d.isoformat()) is not None]
            if len(vals) >= 3:
                cand[k] = sum(vals) / len(vals)
        common = [k for k in cur if k in cand]
        if len(common) >= 3:
            dist = sum(abs(cur[k] - cand[k]) for k in common) / len(common)
            sim = max(0.0, min(1.0, 1.0 - dist / 2.0))
            if sim >= 0.55:
                found.append({"end": cwe, "start": cws, "similarity": sim, "dist": dist, "cand": cand, "common": common})
        cand_end -= timedelta(days=1)
    found.sort(key=lambda x: -x["similarity"])
    picked = []
    for f in found:
        if all(abs((f["end"] - p["end"]).days) >= L for p in picked):
            picked.append(f)
        if len(picked) >= 3:
            break
    items = []
    for p in picked:
        follow = {}
        fws, fwe = p["end"] + timedelta(days=1), p["end"] + timedelta(days=7)
        for k in p["common"]:
            vals = [z_maps[k].get(d.isoformat()) for d in date_range(fws, fwe) if z_maps[k].get(d.isoformat()) is not None]
            if len(vals) >= 2:
                follow[k] = _r(sum(vals) / len(vals) - p["cand"][k], 2)
        diffs = sorted(
            [{"key": k, "label": ANALOG_LABELS[k], "deltaZ": _r(p["cand"][k] - cur[k], 2)} for k in p["common"]],
            key=lambda x: -abs(x["deltaZ"] or 0),
        )[:2]
        items.append({
            "start": p["start"].isoformat(), "end": p["end"].isoformat(), "similarity": _r(p["similarity"], 2),
            "durationDays": L, "points": [
                {"bucket": d.isoformat(), "value": _r(sum(z_maps[k].get(d.isoformat()) for k in p["common"] if z_maps[k].get(d.isoformat()) is not None) / max(1, sum(1 for k in p["common"] if z_maps[k].get(d.isoformat()) is not None)), 2)}
                for d in date_range(p["start"], p["end"])
            ],
            "followup": follow, "differences": diffs,
        })
    for it, p in zip(items, picked):
        it["candidate"] = {k: _r(p["cand"].get(k), 2) for k in cur}
    return {"available": bool(items), "reason": None if items else "Похожих эпизодов в доступной истории не найдено",
            "items": items, "dims": [ANALOG_LABELS[k] for k in cur], "dimKeys": list(cur), "current": {k: _r(cur[k], 2) for k in cur}, "windowDays": L,
            "method": "Средние z-отклонения за окно сравниваются с предыдущими непересекающимися окнами той же длины; сходство = max(0, 1 − среднее |Δz| / 2), порог 0.55.",
            "caveat": "Исторический аналог не является прогнозом."}


def _row_role(ev, key, label, role):
    r = dict(ev.get(key, {}))
    r["key"] = key
    if label:
        r["label"] = label
    r["role"] = role
    return r


def _build_hyp(con_id, title, verdict, level, triggered, support, contradict, neutral, missing, alternatives, method, limitations, persistence, extra=None):
    return {
        "id": con_id, "title": title, "verdict": verdict, "level": level, "levelLabel": LEVEL_LABEL[level],
        "triggered": triggered, "support": support, "contradict": contradict, "neutral": neutral, "missing": missing,
        "alternatives": alternatives, "method": method, "limitations": limitations,
        "persistenceDays": persistence, **(extra or {}),
    }


def _split(EV, specs):
    groups = {"support": [], "contradict": [], "neutral": [], "missing": []}
    for key, scond, ccond in specs:
        row = EV.get(key)
        if row is None:
            groups["missing"].append({"key": key, "label": key, "available": False, "role": "missing"})
            continue
        r = dict(row)
        if not r.get("available") or r.get("z") is None:
            r["role"] = "missing"
            groups["missing"].append(r)
        elif scond(r):
            r["role"] = "support"
            groups["support"].append(r)
        elif ccond(r):
            r["role"] = "contradict"
            groups["contradict"].append(r)
        else:
            r["role"] = "neutral"
            groups["neutral"].append(r)
    return groups


def build_hypotheses(EV, streaks, var_stats, domains, analogs, feats, z_maps, from_d, to_d, ws, we, rec):
    hyps = []
    analog_hit = bool(analogs.get("items"))
    period = {"from": from_d.isoformat(), "to": to_d.isoformat()}
    win = {"from": ws.isoformat(), "to": we.isoformat(), "days": (we - ws).days + 1}

    # --- A: possible reduced recovery ---
    specA = [
        ("hrv", lambda r: r["z"] <= -0.7, lambda r: r["z"] >= 0.5),
        ("rhr", lambda r: r["z"] >= 0.7, lambda r: r["z"] <= -0.5),
        ("sleep", lambda r: r["z"] <= -0.5, lambda r: r["z"] >= 0.5),
        ("load", lambda r: r["z"] >= 0.7, lambda r: r["z"] <= -0.5),
        ("steps", lambda r: r["z"] >= 0.8, lambda r: r["z"] <= -0.5),
    ]
    gA = _split(EV, specA)
    reqA = all(EV[k]["available"] for k in ("hrv", "rhr", "sleep"))
    persA = max(streaks["hrv_low"], streaks["rhr_high"], streaks["sleep_low"])
    trigA = reqA and len(gA["support"]) >= 2
    if not reqA:
        lvlA = "insufficient"
    elif trigA and len(gA["support"]) >= 3 and len(gA["contradict"]) <= 1 and persA >= 3:
        lvlA = "repeated" if analog_hit else "sustained"
    elif trigA:
        lvlA = "preliminary"
    else:
        lvlA = "none"
    hyps.append(_build_hyp(
        "A", "Возможное снижение восстановления",
        "Наблюдается сочетание изменений, совместимое со сниженным восстановлением.",
        lvlA, trigA, gA["support"], gA["contradict"], gA["neutral"], gA["missing"],
        ["Неполный сон в отдельные ночи", "Смена режима измерений или источника данных", "Кратковременная нагрузка без накопления"],
        "Правила по z 7-дневного среднего относительно медианы 28-дневной базы до окна (1.4826·MAD). Поддержка: HRV ниже, пульс покоя выше, сон короче, нагрузка выше. Устойчивость — ≥ 3 поддерживающих признака и ≥ 3 последовательных дней отклонения.",
        ["Не утверждает переутомление или заболевание", "Не заменяет медицинскую оценку", "Чувствительно к пропускам и смене устройства"],
        persA, {"period": period, "analysisWindow": win, "links": [{"label": "Восстановление", "href": "/recovery"}, {"label": "Сердце", "href": "/cardiovascular"}, {"label": "Сон", "href": "/sleep"}]},
    ))

    # --- B: possible load accumulation ---
    specB = [
        ("load", lambda r: r["z"] >= 0.7, lambda r: r["z"] <= -0.5),
        ("steps", lambda r: r["z"] >= 0.8, lambda r: r["z"] <= -0.5),
        ("workout", lambda r: r["z"] >= 0.7, lambda r: r["z"] <= -0.5),
        ("hrv", lambda r: r["z"] <= -0.5, lambda r: r["z"] >= 0.5),
        ("rhr", lambda r: r["z"] >= 0.5, lambda r: r["z"] <= -0.5),
        ("sleep", lambda r: r["z"] <= -0.5, lambda r: r["z"] >= 0.5),
    ]
    gB = _split(EV, specB)
    reqB = EV["load"]["available"] or EV["steps"]["available"]
    load_support = any(r["key"] in ("load", "steps", "workout") for r in gB["support"])
    persB = max(streaks["steps_high"], streaks["load_high"])
    trigB = bool(reqB and load_support)
    if not reqB:
        lvlB = "insufficient"
    elif trigB and len(gB["support"]) >= 3 and len(gB["contradict"]) <= 1 and persB >= 3:
        lvlB = "repeated" if analog_hit else "sustained"
    elif trigB:
        lvlB = "preliminary"
    else:
        lvlB = "none"
    hyps.append(_build_hyp(
        "B", "Возможное накопление нагрузки",
        "Активность и тренировочный объём выросли относительно вашего обычного уровня; оценивается, сопровождается ли это признаками нагрузки на восстановление.",
        lvlB, trigB, gB["support"], gB["contradict"], gB["neutral"], gB["missing"],
        ["Разовый всплеск активности", "Изменение способа учёта шагов/тренировок", "Сезонное увеличение движения"],
        "Сопоставление 7-дневного среднего нагрузки (минуты × пульс / 100), шагов, минут тренировок, HRV, пульса покоя и сна с 28-дневной базой до окна. Устойчивость — ≥ 3 признака и ≥ 3 дня.",
        ["Нагрузка тренировок зависит от полноты WorkoutStatistics", "Не оценивает интенсивность по мощности/каденсу"],
        persB, {"period": period, "analysisWindow": win, "links": [{"label": "Активность", "href": "/activity"}, {"label": "Тренировки", "href": "/workouts"}, {"label": "Восстановление", "href": "/recovery"}]},
    ))

    # --- C: sleep timing change ---
    def shift_of(r):
        if r.get("value") is None or not r.get("baseline"):
            return None
        if r["key"] in ("midpoint", "bedtime", "wake"):
            return _clock_diff(r["value"], r["baseline"]["median"])
        return r["value"] - r["baseline"]["median"]
    jet_vals_wd, jet_vals_we = [], []
    s28 = to_d - timedelta(days=27)
    for d in date_range(s28, to_d):
        k = d.isoformat()
        v = feats["sleep_mid"].get(k)
        if v is None:
            continue
        if d.weekday() >= 5:
            jet_vals_we.append(v)
        else:
            jet_vals_wd.append(v)
    jet = None
    if len(jet_vals_we) >= 2 and len(jet_vals_wd) >= 3:
        jet = (sum(jet_vals_we) / len(jet_vals_we)) - (sum(jet_vals_wd) / len(jet_vals_wd))
    jet_row = {"key": "jetlag", "label": "Разница середины сна: выходные − будни", "unit": "мин", "value": _r(jet, 0), "z": _r(jet / 30.0, 2) if jet is not None else None, "available": jet is not None, "baseline": None, "reason": None if jet is not None else "нужно ≥ 2 ночей выходных и ≥ 3 будних"}
    sv = var_stats["sleep"]
    sleepvar_row = {"key": "sleepvar", "label": "Вариативность длительности сна (CV)", "unit": "%", "value": sv.get("cur_cv"), "z": _r((sv.get("ratio", 1) - 1) * 2.5, 2) if sv.get("ratio") is not None else None, "available": sv["available"], "baseline": {"median": sv.get("base_cv")} if sv["available"] and sv.get("base_cv") is not None else None, "reason": sv.get("reason")}
    EV2 = dict(EV)
    EV2["jetlag"] = jet_row
    EV2["sleepvar"] = sleepvar_row
    def _mid_shift(r):
        sh = shift_of(r)
        return sh
    # classify manually for midpoint/wake using shift
    gC = {"support": [], "contradict": [], "neutral": [], "missing": []}
    def addC(row, role):
        row = dict(row); row["role"] = role
        gC[role].append(row)
    for key, thr_s, thr_c, label in (("midpoint", 30, 10, None), ("wake", 25, 10, None), ("bedtime", 25, 10, None)):
        r = EV[key]
        sh = shift_of(r) if r.get("available") else None
        if not r.get("available") or sh is None:
            addC(r, "missing")
        else:
            rr = dict(r); rr["shiftMin"] = _r(sh, 0)
            if abs(sh) >= thr_s:
                addC(rr, "support")
            elif abs(sh) < thr_c:
                addC(rr, "contradict")
            else:
                addC(rr, "neutral")
    r = EV["sleep"]
    if not r.get("available"):
        addC(r, "missing")
    elif r["z"] <= -0.5:
        addC(r, "support")
    elif r["z"] >= 0.5:
        addC(r, "contradict")
    else:
        addC(r, "neutral")
    for key, thr in (("sleepvar", 0.75), ("jetlag", 1.4)):
        r = EV2[key]
        if not r.get("available") or r.get("z") is None:
            addC(r, "missing")
        elif r["z"] >= thr:
            addC(r, "support")
        elif r["z"] <= -0.2:
            addC(r, "contradict")
        else:
            addC(r, "neutral")
    reqC = EV["midpoint"]["available"] or EV["wake"]["available"]
    trigC = any(x["key"] in ("midpoint", "wake", "bedtime", "jetlag", "sleepvar") for x in gC["support"])
    if not reqC:
        lvlC = "insufficient"
    elif trigC and len(gC["support"]) >= 2 and len(gC["contradict"]) <= 1:
        lvlC = "preliminary"
    elif trigC:
        lvlC = "preliminary"
    else:
        lvlC = "none"
    hyps.append(_build_hyp(
        "C", "Изменение режима сна",
        "Время засыпания, пробуждения или стабильность сна сместились относительно вашей обычной картины.",
        lvlC, trigC, gC["support"], gC["contradict"], gC["neutral"], gC["missing"],
        ["Выходные или отпуск", "Разовое позднее засыпание", "Смена часового пояса"],
        "Сравнение среднего времени засыпания, пробуждения и середины сна с медианой 28-дневной базы; порог сдвига — 25–30 минут. Разница выходные/будни и CV длительности сна оцениваются за последние 28 дней.",
        ["Зависит от наличия SleepAnalysis", "Середина сна чувствительна к единичным поздним ночам"],
        max(streaks["sleep_low"], streaks["sleep_high"]),
        {"period": period, "analysisWindow": win, "links": [{"label": "Сон", "href": "/sleep"}, {"label": "Тренды", "href": "/trends"}]},
    ))

    # --- D: stabilization after deviation ---
    prior_days = [d.isoformat() for d in date_range(ws - timedelta(days=BASE_DAYS), ws - timedelta(days=1))]
    prior_dev = any((z_maps["hrv"].get(d) is not None and z_maps["hrv"].get(d) <= -0.7) or (z_maps["rhr"].get(d) is not None and z_maps["rhr"].get(d) >= 0.7) for d in prior_days)
    def _trend_delta(zm, sign):
        last3 = [zm.get(d.isoformat()) for d in date_range(we - timedelta(days=2), we) if zm.get(d.isoformat()) is not None]
        prev4 = [zm.get(d.isoformat()) for d in date_range(we - timedelta(days=6), we - timedelta(days=3)) if zm.get(d.isoformat()) is not None]
        if len(last3) < 2 or len(prev4) < 2:
            return None
        return sign * ((sum(last3) / len(last3)) - (sum(prev4) / len(prev4)))
    d_hrv = _trend_delta(z_maps["hrv"], 1)
    d_rhr = _trend_delta(z_maps["rhr"], -1)
    htt = {"key": "hrv_trend", "label": "Тренд HRV (последние 3 дня к предыдущим 4)", "unit": "z", "value": _r(d_hrv, 2), "z": _r(d_hrv, 2), "available": d_hrv is not None, "baseline": None, "reason": None if d_hrv is not None else "мало дневных значений"}
    rtt = {"key": "rhr_trend", "label": "Тренд пульса покоя (последние 3 дня к предыдущим 4)", "unit": "z", "value": _r(d_rhr, 2), "z": _r(d_rhr, 2), "available": d_rhr is not None, "baseline": None, "reason": None if d_rhr is not None else "мало дневных значений"}
    improved = (d_hrv is not None and d_hrv >= 0.25) or (d_rhr is not None and d_rhr >= 0.25)
    gD = {"support": [], "contradict": [], "neutral": [], "missing": []}
    def addD(row, role):
        row = dict(row); row["role"] = role; gD[role].append(row)
    for key, ev in (("hrv", EV["hrv"]), ("rhr", EV["rhr"]), ("sleep", EV["sleep"])):
        if not ev.get("available"):
            addD(ev, "missing")
        elif abs(ev["z"]) <= 0.7:
            addD(ev, "support")
        elif abs(ev["z"]) > 1.0:
            addD(ev, "contradict")
        else:
            addD(ev, "neutral")
    addD(htt, "support" if (d_hrv is not None and d_hrv >= 0.25) else ("contradict" if (d_hrv is not None and d_hrv <= -0.25) else ("neutral" if d_hrv is not None else "missing")))
    addD(rtt, "support" if (d_rhr is not None and d_rhr >= 0.25) else ("contradict" if (d_rhr is not None and d_rhr <= -0.25) else ("neutral" if d_rhr is not None else "missing")))
    reqD = bool(prior_dev and (d_hrv is not None or d_rhr is not None))
    trigD = bool(prior_dev and improved and not any(x["key"] in ("hrv", "rhr") for x in gD["contradict"]))
    lvlD = "insufficient" if not (EV["hrv"]["available"] or EV["rhr"]["available"]) else ("preliminary" if trigD else "none")
    hyps.append(_build_hyp(
        "D", "Стабилизация после отклонения",
        "Показатели возвращаются к персональному диапазону после периода отклонения.",
        lvlD, trigD, gD["support"], gD["contradict"], gD["neutral"], gD["missing"],
        ["Колебания внутри обычного диапазона", "Недостаточно дней для подтверждения устойчивости"],
        "Проверяется наличие отклонения в 28 дней до окна, близость текущих HRV/пульса/сна к базе (|z| ≤ 0.7) и улучшение среднего z за последние 3 дня относительно предыдущих 4.",
        ["Требуется история до окна", "Стабилизация может быть кратковременной"],
        streaks["hrv_low"] if not any(x["key"] == "hrv" for x in gD["support"]) else 0,
        {"period": period, "analysisWindow": win, "links": [{"label": "Восстановление", "href": "/recovery"}, {"label": "Сердце", "href": "/cardiovascular"}]},
    ))

    # --- E: physiological variability ---
    var_specs = []
    for key, title in (("hrv", "Вариативность HRV (CV)"), ("rhr", "Вариативность пульса покоя (CV)"), ("sleep", "Вариативность длительности сна (CV)")):
        vs = var_stats[key]
        var_specs.append((key, title, vs))
    gE = {"support": [], "contradict": [], "neutral": [], "missing": []}
    for key, title, vs in var_specs:
        base_cv = vs.get("base_cv") if vs.get("available") else None
        row = {"key": key + "_cv", "label": title, "unit": "%", "value": vs.get("cur_cv"), "z": _r((vs.get("ratio", 1) - 1) * 2.5, 2) if vs.get("ratio") is not None else None, "available": bool(vs.get("available")), "ratio": vs.get("ratio"), "baseline": {"median": base_cv} if base_cv is not None else None, "reason": vs.get("reason")}
        if not row["available"] or row["z"] is None:
            row["role"] = "missing"; gE["missing"].append(row)
        elif vs.get("ratio") is not None and vs["ratio"] >= 1.25:
            row["role"] = "support"; gE["support"].append(row)
        elif vs.get("ratio") is not None and vs["ratio"] <= 0.95:
            row["role"] = "contradict"; gE["contradict"].append(row)
        else:
            row["role"] = "neutral"; gE["neutral"].append(row)
    reqE = len(gE["support"]) + len(gE["neutral"]) + len(gE["contradict"]) >= 2
    trigE = len(gE["support"]) >= 2
    lvlE = "insufficient" if not reqE else ("preliminary" if trigE else "none")
    hyps.append(_build_hyp(
        "E", "Повышенная физиологическая вариативность",
        "Разброс HRV, пульса покоя или длительности сна выше вашего обычного.",
        lvlE, trigE, gE["support"], gE["contradict"], gE["neutral"], gE["missing"],
        ["Единичные выбросы измерений", "Смена устройства или режима сна", "Неполная неделя наблюдений"],
        "CV = SD / среднее × 100 за последние 7 дней периода; сравнение с CV 28-дневной базы до окна. Повышенная вариативность — рост CV не менее чем на 25% по двум и более сигналам.",
        ["Малая выборка (7 дней) делает CV неустойчивым", "Выбросы не удаляются"],
        0,
        {"period": period, "analysisWindow": win, "links": [{"label": "Сердце", "href": "/cardiovascular"}, {"label": "Сон", "href": "/sleep"}]},
    ))

    # --- F: multi-system shift ---
    gF = {"support": [], "contradict": [], "neutral": [], "missing": []}
    avail_dom = 0
    for d in domains:
        row = {"key": d["key"], "label": d["title"], "value": d["value"], "unit": d["unit"], "z": d["deviationZ"], "available": bool(d["availability"] and d["deviationZ"] is not None), "directionText": d["directionText"], "series": []}
        if not row["available"]:
            row["role"] = "missing"; gF["missing"].append(row); continue
        avail_dom += 1
        if abs(row["z"]) >= 1.0:
            row["role"] = "support"; gF["support"].append(row)
        elif abs(row["z"]) <= 0.35:
            row["role"] = "contradict"; gF["contradict"].append(row)
        else:
            row["role"] = "neutral"; gF["neutral"].append(row)
    reqF = avail_dom >= 3
    trigF = len(gF["support"]) >= 2
    lvlF = "insufficient" if not reqF else ("repeated" if (trigF and analog_hit and len(gF["support"]) >= 3) else ("sustained" if trigF and len(gF["support"]) >= 3 else ("preliminary" if trigF else "none")))
    hyps.append(_build_hyp(
        "F", "Совместное изменение нескольких систем",
        "Одновременно изменились показатели двух и более физиологических доменов. Это статистическое сочетание, а не диагноз.",
        lvlF, trigF, gF["support"], gF["contradict"], gF["neutral"], gF["missing"],
        ["Согласованное изменение из-за сезона/нагрузки", "Ошибка источника или смена устройства"],
        "Подсчёт доменов с |z| ≥ 1 по 7-дневному среднему относительно базы: восстановление, сердечно-сосудистая, сон, нагрузка, регулярность, стабильность, дыхание. Нейтральные и стабильные домены фиксируются как противоречащие.",
        ["Домены не независимы: HRV и пульс покоя входят в несколько доменов", "Не классифицирует профиль как заболевание"],
        0,
        {"period": period, "analysisWindow": win, "links": [{"label": "Обзор", "href": "/overview"}, {"label": "Тренды", "href": "/trends"}]},
    ))

    # --- G: long-term adaptation ---
    span_days = (to_d - from_d).days + 1
    def _slope_for(key):
        mp = feats.get(key, {})
        return _slope_per30([(d, mp.get(d.isoformat())) for d in date_range(from_d, to_d)])
    s_vo2, s_rhr, s_hrv, s_load = _slope_for("vo2"), _slope_for("rhr"), _slope_for("hrv"), _slope_for("load")
    def g_row(key, label, val, unit):
        return {"key": key, "label": label, "value": _r(val, 3), "unit": unit, "z": None, "available": val is not None, "baseline": None, "reason": None if val is not None else "недостаточно значений за период", "role": "neutral"}
    rows = [
        (g_row("vo2_trend", "VO₂max: наклон за 30 дней", s_vo2, "ml/kg/min / 30 дн."), s_vo2, s_vo2 is not None and s_vo2 > 0.05, s_vo2 is not None and s_vo2 < -0.05),
        (g_row("rhr_trend", "Пульс покоя: наклон за 30 дней", s_rhr, "bpm / 30 дн."), s_rhr, s_rhr is not None and s_rhr < -0.03, s_rhr is not None and s_rhr > 0.03),
        (g_row("hrv_trend", "HRV: наклон за 30 дней", s_hrv, "мс / 30 дн."), s_hrv, s_hrv is not None and s_hrv > 0.05, s_hrv is not None and s_hrv < -0.05),
        (g_row("load_trend", "Нагрузка: наклон за 30 дней", s_load, "у.е. / 30 дн."), s_load, s_load is not None and s_load > 0.05, s_load is not None and s_load < -0.05),
    ]
    gG = {"support": [], "contradict": [], "neutral": [], "missing": []}
    for row, val, scond, ccond in rows:
        if not row["available"]:
            row["role"] = "missing"; gG["missing"].append(row)
        elif scond:
            row["role"] = "support"; gG["support"].append(row)
        elif ccond:
            row["role"] = "contradict"; gG["contradict"].append(row)
        else:
            row["role"] = "neutral"; gG["neutral"].append(row)
    reqG = span_days >= 30 and sum(1 for r in gG["support"] + gG["neutral"] + gG["contradict"]) >= 2
    trigG = bool(s_vo2 is not None and s_vo2 > 0.05 and ((s_rhr is not None and s_rhr < -0.03) or (s_load is not None and s_load > 0.05) or (s_hrv is not None and s_hrv > 0.05)))
    lvlG = "insufficient" if not reqG else ("sustained" if (trigG and span_days >= 90 and len(gG["support"]) >= 3) else ("preliminary" if trigG else "none"))
    hyps.append(_build_hyp(
        "G", "Изменение долгосрочной адаптации",
        "Наблюдается направленное изменение кардиовыносливости, пульса покоя или нагрузки за выбранный период.",
        lvlG, trigG, gG["support"], gG["contradict"], gG["neutral"], gG["missing"],
        ["Разные условия измерений VO₂max", "Сезонность и смена тренировочного плана"],
        "Наклон дневных значений по методу наименьших квадратов, пересчитанный на 30 дней, за выбранный период. Требуется ≥ 30 дней периода и ≥ 2 доступных ряда; VO₂max — ключевой признак.",
        ["VO₂max измеряется нерегулярно и зависит от условий", "Период короче 30 дней не оценивается"],
        0,
        {"period": period, "analysisWindow": win, "links": [{"label": "Тренды", "href": "/trends"}, {"label": "Тренировки", "href": "/workouts"}]},
    ))

    for h in hyps:
        h["period"] = period
        h["analysisWindow"] = win
    order = sorted(range(len(hyps)), key=lambda i: (-LEVEL_RANK[hyps[i]["level"]], -len(hyps[i]["support"]), -hyps[i]["persistenceDays"]))
    main = None
    for i in order:
        if hyps[i]["triggered"]:
            main = hyps[i]
            break
    return {"items": hyps, "main": main, "triggered": [h for h in sorted(hyps, key=lambda x: (-LEVEL_RANK[x["level"]], -len(x["support"]))) if h["triggered"]], "version": ENGINE_VERSION}


# ---------------- compositions & derived metrics ----------------
def build_seismograph(z_maps, from_d, to_d):
    defs = [("hrv", "HRV"), ("rhr", "Пульс покоя"), ("sleep", "Сон"), ("steps", "Шаги"), ("load", "Нагрузка"), ("resp", "Дыхание")]
    days = [d.isoformat() for d in date_range(from_d, to_d)]
    tracks = []
    for key, label in defs:
        zm = z_maps.get(key, {})
        tracks.append({"key": key, "label": label, "values": [_r(zm.get(d), 2) for d in days]})
    episodes = []
    cur = None
    for d in days:
        strong = [label for key, label in defs if (z_maps.get(key, {}).get(d) is not None and abs(z_maps[key][d]) >= 1.0)]
        key_sig = tuple(sorted(strong))
        if len(strong) >= 2:
            if cur and cur["end"] == (date.fromisoformat(d) - timedelta(days=1)).isoformat():
                cur["end"] = d
                cur["days"] += 1
                cur["maxTracks"] = max(cur["maxTracks"], len(strong))
                cur["metrics"] = sorted(set(cur["metrics"]) | set(strong))
            else:
                cur = {"start": d, "end": d, "days": 1, "maxTracks": len(strong), "metrics": sorted(strong)}
                episodes.append(cur)
        else:
            cur = None
    return {"days": days, "tracks": tracks, "episodes": episodes,
            "method": "Дневные z-отклонения от предыдущей 28-дневной базы (без текущего дня и оцениваемого окна). Эпизод — ≥ 2 дорожек с |z| ≥ 1 в один день."}


def build_changepoints(feats, from_d, to_d):
    defs = [("hrv", "HRV SDNN"), ("rhr", "Пульс покоя"), ("sleep", "Сон"), ("steps", "Шаги"), ("resp", "Дыхание")]
    found = []
    for key, title in defs:
        mp = feats.get(key, {})
        pts = [(d, mp.get(d.isoformat())) for d in date_range(from_d, to_d) if mp.get(d.isoformat()) is not None]
        if len(pts) < 10:
            continue
        best = None
        for k in range(5, len(pts) - 4):
            a = [v for _, v in pts[:k]]
            b = [v for _, v in pts[k:]]
            ma, mb = sum(a) / len(a), sum(b) / len(b)
            sd = math.sqrt((statistics.pstdev(a) ** 2 + statistics.pstdev(b) ** 2) / 2.0)
            effect = abs(mb - ma) / max(sd, 1e-9)
            if best is None or effect > best["effect"]:
                best = {"effect": effect, "date": pts[k][0].isoformat(), "before": ma, "after": mb, "n_before": len(a), "n_after": len(b), "shift": mb - ma}
        if best and best["effect"] >= 0.9:
            found.append({"key": key, "title": title, "effect": _r(best["effect"], 2), "date": best["date"],
                          "before": _r(best["before"], 2), "after": _r(best["after"], 2), "shift": _r(best["shift"], 2),
                          "nBefore": best["n_before"], "nAfter": best["n_after"]})
    found.sort(key=lambda x: -x["effect"])
    found = found[:6]
    for f in found:
        fd = date.fromisoformat(f["date"])
        f["coMetrics"] = [g["title"] for g in found if g is not f and abs((date.fromisoformat(g["date"]) - fd).days) <= 3]
    return {"items": found, "method": "Одноточечный поиск сдвига: для каждого разбиения (минимум 5 значений до и после) считается |Δ средних| / объединённое SD; выбирается максимум, порог 0.9. Это эвристика, а не доказательство причинности."}


def build_lag_matrix(feats, from_d, to_d):
    defs = [("hrv", "HRV"), ("rhr", "Пульс покоя"), ("sleep", "Сон"), ("steps", "Шаги"), ("load", "Нагрузка"), ("resp", "Дыхание")]
    cells = []
    for a, la in defs:
        for b, lb in defs:
            if a == b:
                continue
            best = None
            for lag in range(0, 4):
                pts = []
                for d in date_range(from_d, to_d - timedelta(days=lag)):
                    va = feats[a].get(d.isoformat())
                    vb = feats[b].get((d + timedelta(days=lag)).isoformat())
                    if va is not None and vb is not None:
                        pts.append((va, vb))
                r = _pearson(pts) if len(pts) >= 14 else None
                if r is not None and (best is None or abs(r) > abs(best[1])):
                    best = (lag, r, len(pts))
            if best:
                cells.append({"a": a, "b": b, "lag": best[0], "r": _r(best[1], 3), "n": best[2], "available": True})
            else:
                cells.append({"a": a, "b": b, "lag": None, "r": None, "n": 0, "available": False})
    return {"metrics": [{"key": k, "label": l} for k, l in defs], "lags": [0, 1, 2, 3], "cells": cells,
            "method": "Пирсонова корреляция дневных значений A(t) и B(t+lag), lag 0–3 дня; в ячейке — лаг с максимальным |r|. Требуется n ≥ 14. Не учитывает автокорреляцию и множественные сравнения.",
            "caveat": "Ассоциация не означает причинность. Выбор лучшего лага увеличивает риск случайной находки."}


def build_constellation(feats, EV, from_d, to_d):
    defs = [("hrv", "HRV"), ("rhr", "Пульс покоя"), ("sleep", "Сон"), ("steps", "Шаги"), ("load", "Нагрузка"), ("resp", "Дыхание"), ("temp", "Темп. запястья"), ("spo2", "SpO₂")]
    nodes = []
    for key, label in defs:
        mp = feats.get(key, {})
        days_with = sum(1 for d in date_range(from_d, to_d) if mp.get(d.isoformat()) is not None)
        z = EV.get(key, {}).get("z") if EV.get(key, {}).get("available") else None
        nodes.append({"id": key, "label": label, "coverage": days_with, "deviationZ": z, "flagged": bool(z is not None and abs(z) >= 1.0), "available": days_with > 0})
    edges = []
    for i in range(len(defs)):
        for j in range(i + 1, len(defs)):
            a, la = defs[i]
            b, lb = defs[j]
            pts = []
            for d in date_range(from_d, to_d):
                va = feats[a].get(d.isoformat())
                vb = feats[b].get(d.isoformat())
                if va is not None and vb is not None:
                    pts.append((va, vb, d.isoformat()))
            if len(pts) < 14:
                continue
            r = _pearson([(p[0], p[1]) for p in pts])
            if r is None or abs(r) < 0.2:
                continue
            step = max(1, len(pts) // 60)
            edges.append({"a": a, "b": b, "r": _r(r, 3), "n": len(pts), "labelA": la, "labelB": lb,
                          "points": [[_r(p[0], 2), _r(p[1], 2), p[2]] for p in pts[::step]]})
    return {"nodes": nodes, "edges": edges, "method": "Ребро — Пирсонова корреляция дневных значений за период, n ≥ 14 и |r| ≥ 0.2. Толщина — |r|, сплошная — r > 0, пунктир — r < 0. Размер узла — число дней с данными.", "caveat": "Ассоциация не означает причинность."}


def build_phase_space(z_maps, from_d, to_d):
    pts = []
    for d in date_range(from_d, to_d):
        x = z_maps["steps"].get(d.isoformat())
        y = z_maps["hrv"].get(d.isoformat())
        if x is not None and y is not None:
            pts.append({"bucket": d.isoformat(), "x": _r(x, 2), "y": _r(y, 2)})
    return {"points": pts,
            "axes": {"x": "Относительная активность (шаги, z)", "y": "Относительный HRV (z)"},
            "method": "X — z дневных шагов, Y — z дневного HRV относительно предыдущей 28-дневной базы (без текущего дня). Точка — день, линия — последовательность дней.",
            "caveat": "Квадранты не являются диагнозами или медицинскими категориями."}


def build_river(con, from_d, to_d, feats, settings, rec=None):
    if rec is None:
        rec = analytics.compute_recovery(con, to_d, settings, history_days=min(365, max(120, (to_d - from_d).days + 30)))
    rec_map = {h["date"]: h["score"] for h in rec.get("history", [])}
    days = []
    for d in date_range(from_d, to_d):
        k = d.isoformat()
        days.append({"bucket": k, "load": _r(feats["load"].get(k), 1), "sleep": _r(feats["sleep"].get(k), 1),
                     "hrv": _r(feats["hrv"].get(k), 1), "rhr": _r(feats["rhr"].get(k), 1), "recovery": _r(rec_map.get(k), 1)})
    return {"days": days, "method": "Слои: нагрузка (у.е.), сон (мин), HRV (мс), пульс покоя (bpm), индекс восстановления (экспериментальный SALUS v1.0). Общая ось дат, каждый слой масштабируется отдельно."}


def build_cardio_section(con, feats, EV, z_maps, streaks, var_stats, from_d, to_d, ws, we):
    f_dt, t_dt = analytics._bounds(from_d, to_d)
    dn = con.execute("""
        SELECT avg(value_num) FILTER (WHERE hour(start_ts) BETWEEN 0 AND 5),
               avg(value_num) FILTER (WHERE hour(start_ts) BETWEEN 6 AND 21)
        FROM records WHERE slug='heartRate' AND start_ts >= ? AND start_ts < ?
    """, [f_dt, t_dt]).fetchone()
    night_avg = con.execute("""
        SELECT avg(r.value_num) FROM sleep_nights n JOIN records r
          ON r.slug='heartRate' AND r.start_ts BETWEEN n.bedtime AND n.wake_ts
        WHERE n.date >= ? AND n.date <= ?
    """, [from_d, to_d]).fetchone()
    conc_days, conc_ok = [], 0
    for d in date_range(from_d, to_d):
        zh, zr = z_maps["hrv"].get(d.isoformat()), z_maps["rhr"].get(d.isoformat())
        if zh is not None and zr is not None and abs(zh) >= 0.5 and abs(zr) >= 0.5:
            conc_days.append(d)
            if (zh > 0 and zr < 0) or (zh < 0 and zr > 0):
                conc_ok += 1
    conc_pct = _r(100.0 * conc_ok / len(conc_days), 0) if conc_days else None
    high_load_days = [d for d in date_range(from_d, to_d) if (z_maps["load"].get(d.isoformat()) or 0) >= 0.8]
    after, other = [], []
    for d in date_range(from_d, to_d):
        z = z_maps["hrv"].get(d.isoformat())
        if z is None:
            continue
        if any(0 < (d - h).days <= 3 for h in high_load_days):
            after.append(z)
        else:
            other.append(z)
    traj = _r((sum(after) / len(after)) - (sum(other) / len(other)), 2) if after and other else None
    def sl(mp):
        return _slope_per30([(d, mp.get(d.isoformat())) for d in date_range(from_d, to_d)])
    hv, rv = var_stats["hrv"], var_stats["rhr"]
    return {
        "items": [
            {"key": "rhr_deviation", "label": "Отклонение пульса в покое от личной нормы", "value": EV["rhr"]["z"], "unit": "z", "available": EV["rhr"]["available"] and EV["rhr"]["z"] is not None},
            {"key": "hrv_deviation", "label": "Отклонение HRV от личной нормы", "value": EV["hrv"]["z"], "unit": "z", "available": EV["hrv"]["available"] and EV["hrv"]["z"] is not None},
            {"key": "hrv_stability", "label": "Стабильность HRV (CV)", "value": hv.get("cur_cv"), "unit": "% CV", "available": hv["available"], "note": f"база {hv.get('base_cv')}%" if hv["available"] else None},
            {"key": "day_night_diff", "label": "Разница дневного и ночного пульса", "value": _r((dn[1] - dn[0]) if dn and dn[0] is not None and dn[1] is not None else None, 0), "unit": "bpm", "available": bool(dn and dn[0] is not None and dn[1] is not None)},
            {"key": "nocturnal_hr", "label": "Средний пульс во сне", "value": _r(night_avg[0] if night_avg else None, 0), "unit": "bpm", "available": bool(night_avg and night_avg[0] is not None)},
            {"key": "concordance", "label": "Согласованность HRV и пульса покоя", "value": conc_pct, "unit": "% дней", "available": conc_pct is not None, "note": f"n = {len(conc_days)} дней с |z| ≥ 0.5"},
            {"key": "after_load_hrv", "label": "HRV в дни 1–3 после высокой нагрузки", "value": traj, "unit": "Δz", "available": traj is not None, "note": f"высокая нагрузка: {len(high_load_days)} дн."},
            {"key": "hrv_drift", "label": "Долгосрочное смещение HRV", "value": _r(sl(feats["hrv"]), 2), "unit": "мс / 30 дн.", "available": sl(feats["hrv"]) is not None},
            {"key": "rhr_drift", "label": "Долгосрочное смещение пульса покоя", "value": _r(sl(feats["rhr"]), 2), "unit": "bpm / 30 дн.", "available": sl(feats["rhr"]) is not None},
            {"key": "hrv_trajectory", "label": "Динамика HRV после нагрузки (1–3 дня)", "value": _r(traj, 2), "unit": "Δz", "available": traj is not None},
        ],
        "method": "Отклонения — z 7-дневного среднего от 28-дневной базы до окна. Согласованность — доля дней, когда HRV и пульс покоя одновременно отклонялись в противоположные стороны (|z| ≥ 0.5). Постнагрузочный HRV — разница среднего z HRV в дни 1–3 после дней с z нагрузки ≥ 0.8 и в остальные дни. Наклон — МНК на 30 дней.",
        "caveat": "Ассоциации описательные; не являются диагнозами.",
    }


def build_sleep_section(con, feats, EV, var_stats, from_d, to_d, ws, we, settings):
    mid_vals = _win_vals(feats["sleep_mid"], ws, we)
    mid_base = _base(feats["sleep_mid"], ws)
    mid_sd = _sd(mid_vals)
    base_mid_sd = _sd(_win_vals(feats["sleep_mid"], ws - timedelta(days=BASE_DAYS), ws - timedelta(days=1))) if mid_base else None
    drift = (sum(mid_vals) / len(mid_vals) - mid_base["median"]) if mid_vals and mid_base else None
    s28 = to_d - timedelta(days=27)
    wd_mid, we_mid, wd_sleep, we_sleep = [], [], [], []
    for d in date_range(s28, to_d):
        k = d.isoformat()
        is_we = d.weekday() >= 5
        if feats["sleep_mid"].get(k) is not None:
            (we_mid if is_we else wd_mid).append(feats["sleep_mid"][k])
        if feats["sleep"].get(k) is not None:
            (we_sleep if is_we else wd_sleep).append(feats["sleep"][k])
    jetlag = (sum(we_mid) / len(we_mid) - sum(wd_mid) / len(wd_mid)) if len(we_mid) >= 2 and len(wd_mid) >= 3 else None
    weekend_comp = (sum(we_sleep) / len(we_sleep) - sum(wd_sleep) / len(wd_sleep)) if len(we_sleep) >= 2 and len(wd_sleep) >= 3 else None
    target = float(settings.get("sleepTargetMin") or 480)
    bal_vals = [target - feats["sleep"][d.isoformat()] for d in date_range(ws, we) if feats["sleep"].get(d.isoformat()) is not None]
    balance = sum(bal_vals) if bal_vals else None
    frag = window_stat(feats["sleep_frag"], ws, we)
    sv = var_stats["sleep"]
    # sleep-HRV association: sleep_t vs hrv_{t+1}
    pairs = []
    for d in date_range(from_d, to_d - timedelta(days=1)):
        s_ = feats["sleep"].get(d.isoformat())
        h_ = feats["hrv"].get((d + timedelta(days=1)).isoformat())
        if s_ is not None and h_ is not None:
            pairs.append((s_, h_))
    r_sleep_hrv = _pearson(pairs) if len(pairs) >= 14 else None
    items = [
        {"key": "sleep_regularity", "label": "Регулярность времени сна (SD середины)", "value": _r(mid_sd, 0), "unit": "мин", "available": mid_sd is not None and base_mid_sd is not None, "note": f"база {_r(base_mid_sd, 0)} мин" if base_mid_sd is not None else None},
        {"key": "sleep_timing_drift", "label": "Смещение времени засыпания/середины сна", "value": _r(drift, 0), "unit": "мин", "available": drift is not None, "note": "текущее окно к базе"},
        {"key": "sleep_midpoint", "label": "Середина окна сна (среднее)", "value": _r(_clock_from_noon(sum(mid_vals) / len(mid_vals)), 0) if mid_vals else None, "unit": "clock", "available": bool(mid_vals), "note": "среднее по круговой шкале вокруг полудня"},
        {"key": "social_jetlag", "label": "Разница середины сна выходные − будни", "value": _r(jetlag, 0), "unit": "мин", "available": jetlag is not None, "note": "за 28 дней"},
        {"key": "sleep_fragmentation", "label": "Фрагментация сна (Awake / InBed)", "value": _r(frag.get("value"), 1), "unit": "%", "available": frag["available"], "note": f"база {frag.get('baseline', {}).get('median')}%" if frag.get("baseline") else None},
        {"key": "sleep_balance", "label": "Баланс сна за окно (цель − сон)", "value": _r(balance, 0), "unit": "мин", "available": balance is not None, "note": f"цель {int(target)} мин"},
        {"key": "sleep_variability", "label": "Изменчивость длительности сна (CV)", "value": sv.get("cur_cv"), "unit": "% CV", "available": sv["available"], "note": f"база {sv.get('base_cv')}%" if sv.get("base_cv") is not None else None},
        {"key": "weekend_compensation", "label": "Компенсация сна в выходные", "value": _r(weekend_comp, 0), "unit": "мин", "available": weekend_comp is not None, "note": "выходные − будни, 28 дней"},
        {"key": "circadian_stability", "label": "Стабильность суточного режима", "value": _r(mid_sd, 0) if mid_sd is not None else None, "unit": "мин SD", "available": mid_sd is not None and base_mid_sd is not None, "note": f"SD середины сна; база {_r(base_mid_sd, 0)} мин"},
        {"key": "sleep_hrv_assoc", "label": "Связь сна с HRV следующего дня", "value": _r(r_sleep_hrv, 3), "unit": "r", "available": r_sleep_hrv is not None, "note": f"n = {len(pairs)} дней"},
    ]
    return {"items": items,
            "method": "Середина сна = (засыпание + пробуждение)/2 в локальном времени; рабочие ночи разделены на эпизоды по паузе > 60 мин, дневные эпизоды короче 2,5 ч не считаются ночным сном, время в постели не включает паузы между эпизодами. Статистика середины сна и времени засыпания считается от полудня, поэтому переход через полночь не разрывает шкалу. Social jetlag — разница средних середин в выходные и будни за 28 дней. Фрагментация = awake_min / inbed_min × 100. Баланс сна — сумма (цель − длительность) по ночам окна. Связь сна и HRV — Пирсон по дневным парам, n ≥ 14.",
            "caveat": "Стадии Deep/REM не используются как самостоятельное доказательство качества восстановления."}


def build_activity_section(con, feats, from_d, to_d):
    f_dt, t_dt = analytics._bounds(from_d, to_d)
    hourly = con.execute("""
        WITH h AS (
            SELECT start_ts::DATE AS d, hour(start_ts) AS h, sum(value_num) AS v
            FROM records WHERE slug='steps' AND start_ts >= ? AND start_ts < ?
            GROUP BY 1, 2
        ) SELECT h, avg(v) FROM h GROUP BY 1 ORDER BY 1
    """, [f_dt, t_dt]).fetchall()
    hourly_vals = {int(h): float(v or 0) for h, v in hourly}
    total_h = sum(hourly_vals.values())
    top3 = sum(sorted(hourly_vals.values(), reverse=True)[:3]) if hourly_vals else 0
    concentration = 100.0 * top3 / total_h if total_h else None
    peak_hour, peak_val = None, -1
    for h in range(0, 23):
        v = hourly_vals.get(h, 0) + hourly_vals.get(h + 1, 0)
        if v > peak_val:
            peak_val, peak_hour = v, h
    parts = {"night": sum(hourly_vals.get(h, 0) for h in range(0, 6)), "morning": sum(hourly_vals.get(h, 0) for h in range(6, 12)),
             "day": sum(hourly_vals.get(h, 0) for h in range(12, 18)), "evening": sum(hourly_vals.get(h, 0) for h in range(18, 24))}
    dist = {k: _r(100.0 * v / total_h, 1) if total_h else None for k, v in parts.items()}
    steps_vals = [(d, feats["steps"].get(d.isoformat())) for d in date_range(from_d, to_d)]
    present = [v for _, v in steps_vals if v is not None]
    missing_days = sum(1 for _, v in steps_vals if v is None)
    cv = _r(statistics.pstdev(present) / (sum(present) / len(present)) * 100.0, 1) if len(present) >= 3 and sum(present) > 0 else None
    regularity = _r(max(0.0, min(100.0, 100.0 - cv)), 0) if cv is not None else None
    med = statistics.median(present) if present else None
    consistency = _r(100.0 * sum(1 for v in present if med and abs(v - med) <= 0.2 * med) / len(present), 0) if present and med else None
    streak, best_streak = 0, 0
    for _, v in steps_vals:
        if v is not None and med and v < 0.5 * med:
            streak += 1
            best_streak = max(best_streak, streak)
        else:
            streak = 0
    prev_from, prev_to = analytics._period_prev(from_d, to_d)
    pf_dt, pt_dt = analytics._bounds(prev_from, prev_to)
    prev_hourly = con.execute("""
        SELECT hour(start_ts) AS h, avg(value_num) FROM records
        WHERE slug='steps' AND start_ts >= ? AND start_ts < ? GROUP BY 1
    """, [pf_dt, pt_dt]).fetchall()
    prev_best = max(prev_hourly, key=lambda x: x[1] or 0)[0] if prev_hourly else None
    wd, we_ = [], []
    for d, v in steps_vals:
        if v is None:
            continue
        (we_ if d.weekday() >= 5 else wd).append(v)
    weekly = (sum(we_) / len(we_) - sum(wd) / len(wd)) if wd and we_ else None
    items = [
        {"key": "activity_regularity", "label": "Регулярность активности (100 − CV шагов)", "value": regularity, "unit": "%", "available": regularity is not None},
        {"key": "activity_concentration", "label": "Концентрация движения в 3 самых активных часах", "value": _r(concentration, 1), "unit": "%", "available": concentration is not None},
        {"key": "peak_window", "label": "Наиболее активное 2-часовое окно", "value": f"{peak_hour:02d}:00–{(peak_hour + 2) % 24:02d}:00" if peak_hour is not None and total_h else None, "unit": "", "available": peak_hour is not None and total_h > 0},
        {"key": "weekly_rhythm", "label": "Недельный ритм: выходные − будни", "value": _r(weekly, 0), "unit": "шагов", "available": weekly is not None},
        {"key": "inactivity_streak", "label": "Максимальная череда дней < 50% медианы (с записями)", "value": best_streak, "unit": "дн.", "available": bool(present), "note": f"дней без записей шагов: {missing_days} (не считаются неподвижностью)"},
        {"key": "activity_consistency", "label": "Доля дней в пределах ±20% медианы", "value": consistency, "unit": "%", "available": consistency is not None},
        {"key": "activity_shift", "label": "Смещение пикового часа к прошлому периоду", "value": _r((peak_hour - prev_best + 24) % 24 if peak_hour is not None and prev_best is not None else None, 0), "unit": "ч", "available": peak_hour is not None and prev_best is not None},
        {"key": "activity_cv", "label": "Изменчивость дневных шагов (CV)", "value": cv, "unit": "% CV", "available": cv is not None},
    ]
    return {"items": items, "movementDistribution": dist, "missingDays": missing_days,
            "method": "Часы активности — среднее ежедневных шагов по часу. Концентрация — доля шагов в трёх лучших часах. Inactivity streak — последовательные дни с записанными шагами ниже 50% личной медианы; дни без записей не считаются неподвижностью. Пиковое окно — лучшее двухчасовое окно по средним шагам.",
            "caveat": "Отсутствие записей движения не является доказательством неподвижности."}


def build_recovery_section(con, feats, EV, streaks, from_d, to_d, ws, we, settings, rec=None):
    if rec is None:
        rec = analytics.compute_recovery(con, to_d, settings, history_days=min(365, max(120, (to_d - from_d).days + 30)))
    hist = {h["date"]: h["score"] for h in rec.get("history", [])}
    def avg_range(s, e):
        vals = [hist.get(d.isoformat()) for d in date_range(s, e) if hist.get(d.isoformat()) is not None]
        return (sum(vals) / len(vals) if vals else None), len(vals)
    cur7, n7 = avg_range(ws, we)
    prev7_start = ws - timedelta(days=7)
    prev7, nprev = avg_range(prev7_start, ws - timedelta(days=1))
    momentum = _r(cur7 - prev7, 1) if cur7 is not None and prev7 is not None else None
    # persistence: consecutive days ending to_d with score < 45
    persist = 0
    d = to_d
    while hist.get(d.isoformat()) is not None and hist[d.isoformat()] < 45:
        persist += 1
        d -= timedelta(days=1)
    volatility = None
    vol_vals = [hist.get(d.isoformat()) for d in date_range(to_d - timedelta(days=13), to_d) if hist.get(d.isoformat()) is not None]
    if len(vol_vals) >= 4:
        volatility = _r(statistics.pstdev(vol_vals), 1)
    load7, _ = analytics._window_avg(feats["load"], to_d, 7)
    load_base = _base(feats["load"], ws)
    load_ratio = _r(load7 / load_base["median"], 2) if load7 is not None and load_base and load_base["median"] else None
    balance = _r(load_ratio / ((cur7 / 50.0) if cur7 is not None and cur7 > 0 else None), 2) if load_ratio is not None and cur7 is not None else None
    cum_load = sum(v for d in date_range(from_d, to_d) if (v := feats["load"].get(d.isoformat())) is not None)
    # recovery lag: best correlation load_t with recovery_{t+lag}
    lag_best = None
    for lag in range(0, 4):
        pts = []
        for d in date_range(from_d, to_d - timedelta(days=lag)):
            lv = feats["load"].get(d.isoformat())
            rv = hist.get((d + timedelta(days=lag)).isoformat())
            if lv is not None and rv is not None:
                pts.append((lv, rv))
        r = _pearson(pts) if len(pts) >= 10 else None
        if r is not None and (lag_best is None or abs(r) > abs(lag_best[1])):
            lag_best = (lag, r, len(pts))
    # baseline return time: days after a low-HRV day until HRV z returns to >= -0.5
    z_h = _daily_z(feats["hrv"], from_d - timedelta(days=30), to_d)
    returns = []
    d = from_d
    while d <= to_d:
        z0 = z_h.get(d.isoformat())
        if z0 is not None and z0 <= -1.0:
            k = 1
            while k < 10 and d + timedelta(days=k) <= to_d:
                zk = z_h.get((d + timedelta(days=k)).isoformat())
                if zk is not None and zk > -0.5:
                    returns.append(k)
                    break
                k += 1
            d += timedelta(days=7)
        else:
            d += timedelta(days=1)
    items = [
        {"key": "recovery_momentum", "label": "Recovery Momentum (7 дн. к предыдущим 7)", "value": momentum, "unit": "балла", "available": momentum is not None},
        {"key": "recovery_persistence", "label": "Recovery Persistence (дней подряд < 45)", "value": persist, "unit": "дн.", "available": hist.get(to_d.isoformat()) is not None},
        {"key": "recovery_volatility", "label": "Recovery Volatility (SD за 14 дней)", "value": volatility, "unit": "балла", "available": volatility is not None},
        {"key": "activity_load", "label": "Activity Load (7 дн. к медиане 28 дней)", "value": load_ratio, "unit": "×", "available": load_ratio is not None},
        {"key": "load_recovery_balance", "label": "Load-Recovery Balance (нагрузка / восстановление)", "value": balance, "unit": "×", "available": balance is not None},
        {"key": "cumulative_load", "label": "Cumulative Load за период", "value": _r(cum_load, 0), "unit": "у.е.", "available": True},
        {"key": "recovery_lag", "label": "Recovery Lag (лучший лаг нагрузки к восстановлению)", "value": f"{lag_best[0]} дн. · r {lag_best[1]:.2f}" if lag_best else None, "unit": "", "available": lag_best is not None},
        {"key": "baseline_return", "label": "Baseline Return Time (HRV, дней после эпизода)", "value": _r(sum(returns) / len(returns), 1) if returns else None, "unit": "дн.", "available": bool(returns), "note": f"эпизодов: {len(returns)}"},
        {"key": "consecutive_deviation", "label": "Consecutive Deviation Days (HRV/пульс/сон)", "value": max(streaks["hrv_low"], streaks["rhr_high"], streaks["sleep_low"]), "unit": "дн.", "available": True},
    ]
    return {"items": items,
            "method": "Индекс восстановления — экспериментальный SALUS v1.0 (см. методологию). Momentum — разница средних 7 дней и предыдущих 7 дней. Persistence — дни подряд со score < 45. Volatility — SD за 14 дней. Activity Load — 7-дневная нагрузка к медиане 28-дневной базы. Balance — Activity Load / (Recovery/50). Cumulative Load — сумма нагрузки за период. Recovery Lag — лучший |r| между нагрузкой дня t и восстановлением t+lag (0–3 дн., n ≥ 10). Baseline Return Time — среднее число дней от дня HRV z ≤ −1 до HRV z > −0.5 (эпизоды с шагом 7 дней).",
            "caveat": "Индекс восстановления не прошёл валидацию как медицинская шкала и помечен экспериментальным."}


def _hourly_steps(con, f_dt, t_dt, weekend=None):
    where_wd = ""
    if weekend is True:
        where_wd = "AND isodow(start_ts) IN (6, 7)"
    elif weekend is False:
        where_wd = "AND isodow(start_ts) IN (1, 2, 3, 4, 5)"
    rows = con.execute(f"""
        WITH h AS (
            SELECT start_ts::DATE AS d, hour(start_ts) AS h, sum(value_num) AS v
            FROM records WHERE slug='steps' AND start_ts >= ? AND start_ts < ? {where_wd}
            GROUP BY 1, 2
        ) SELECT h, avg(v) FROM h GROUP BY 1
    """, [f_dt, t_dt]).fetchall()
    m = {int(h): float(v or 0) for h, v in rows}
    return [_r(m.get(h), 0) for h in range(24)]


def _hourly_hr(con, f_dt, t_dt):
    rows = con.execute("""
        SELECT hour(start_ts) AS h, avg(value_num) FROM records
        WHERE slug='heartRate' AND start_ts >= ? AND start_ts < ? AND value_num IS NOT NULL GROUP BY 1
    """, [f_dt, t_dt]).fetchall()
    m = {int(h): float(v) for h, v in rows if v is not None}
    return [_r(m.get(h), 1) for h in range(24)]


def build_circadian(con, from_d, to_d):
    pf, pt = analytics._period_prev(from_d, to_d)
    f_dt, t_dt = analytics._bounds(from_d, to_d)
    pf_dt, pt_dt = analytics._bounds(pf, pt)
    return {
        "steps": {"current": _hourly_steps(con, f_dt, t_dt), "previous": _hourly_steps(con, pf_dt, pt_dt),
                  "weekday": _hourly_steps(con, f_dt, t_dt, weekend=False), "weekend": _hourly_steps(con, f_dt, t_dt, weekend=True)},
        "heartRate": {"current": _hourly_hr(con, f_dt, t_dt), "previous": _hourly_hr(con, pf_dt, pt_dt)},
        "previousPeriod": {"from": pf.isoformat(), "to": pt.isoformat()},
        "method": "Средние шаги по часу за день (сумма часа, затем среднее по дням) и средний пульс по часу. Текущий период сравнивается с предыдущим равным периодом и с буднями/выходными.",
    }


def data_quality(con, from_d, to_d):
    total_days = (to_d - from_d).days + 1
    f_dt, t_dt = analytics._bounds(from_d, to_d)
    rows = con.execute("""
        SELECT slug, count(*) AS cnt, count(DISTINCT start_ts::DATE) AS days, min(start_ts) AS mn, max(start_ts) AS mx
        FROM records WHERE slug IS NOT NULL AND slug != '' AND start_ts >= ? AND start_ts < ? GROUP BY slug
    """, [f_dt, t_dt]).fetchall()
    sources = defaultdict(list)
    for slug, src in con.execute("SELECT DISTINCT slug, source FROM records WHERE start_ts >= ? AND start_ts < ? AND slug IS NOT NULL", [f_dt, t_dt]).fetchall():
        if src:
            sources[slug].append(src)
    gaps = {}
    try:
        for slug, g in con.execute("""
            WITH d AS (SELECT DISTINCT slug, start_ts::DATE AS day FROM records WHERE start_ts >= ? AND start_ts < ? AND slug IS NOT NULL),
                 g AS (SELECT slug, day - lag(day) OVER (PARTITION BY slug ORDER BY day) AS gap FROM d)
            SELECT slug, max(gap) FROM g GROUP BY slug
        """, [f_dt, t_dt]).fetchall():
            gaps[slug] = int(g) - 1 if g is not None else 0
    except Exception:
        pass
    mid_dt = datetime.combine(from_d + timedelta(days=total_days // 2), time.min)
    halves = {r[0]: (int(r[1]), int(r[2])) for r in con.execute("""
        SELECT slug, count(*) FILTER (WHERE start_ts < ?), count(*) FILTER (WHERE start_ts >= ?)
        FROM records WHERE start_ts >= ? AND start_ts < ? AND slug IS NOT NULL GROUP BY slug
    """, [mid_dt, mid_dt, f_dt, t_dt]).fetchall()}
    overlaps = {}
    try:
        for slug, cnt in con.execute("""
            SELECT slug, count(*) FROM (
                SELECT slug, start_ts, end_ts, value_num FROM records
                WHERE start_ts >= ? AND start_ts < ? AND slug IS NOT NULL
                GROUP BY 1, 2, 3, 4 HAVING count(DISTINCT source) > 1
            ) GROUP BY slug
        """, [f_dt, t_dt]).fetchall():
            overlaps[slug] = int(cnt)
    except Exception:
        pass
    items = []
    first_days = total_days // 2 or 1
    second_days = total_days - first_days or 1
    for slug, cnt, days, mn, mx in rows:
        meta = catalog.BY_SLUG.get(slug)
        h1, h2 = halves.get(slug, (0, 0))
        freq_change = _r(((h2 / second_days) / (h1 / first_days) - 1) * 100, 0) if h1 > 0 else None
        items.append({
            "key": slug, "title": meta.title_ru if meta else slug, "unit": meta.unit if meta else "",
            "count": int(cnt), "daysWithData": int(days), "coveragePct": _r(100.0 * days / total_days, 0),
            "density": _r(cnt / total_days, 2), "lastRecord": analytics.iso_local(mx) if mx else None,
            "sources": sorted(sources.get(slug, [])), "longestGapDays": gaps.get(slug),
            "frequencyChangePct": freq_change, "sourceOverlaps": overlaps.get(slug, 0),
        })
    try:
        s = con.execute("SELECT count(*), min(date), max(date) FROM sleep_nights WHERE date >= ? AND date <= ? AND total_asleep_min > 0", [from_d, to_d]).fetchone()
        if s and s[0]:
            items.append({"key": "sleep", "title": "Ночь сна (SleepAnalysis)", "unit": "ночей", "count": int(s[0]),
                          "daysWithData": int(s[0]), "coveragePct": _r(100.0 * s[0] / total_days, 0), "density": _r(s[0] / total_days, 2),
                          "lastRecord": analytics.iso_local(datetime.combine(s[2], time.min)), "sources": ["Apple Watch / iPhone (выбран наиболее детальный)"],
                          "longestGapDays": None, "frequencyChangePct": None, "sourceOverlaps": 0})
    except Exception:
        pass
    try:
        w = con.execute("SELECT count(*), min(start_ts), max(start_ts) FROM workouts WHERE start_ts >= ? AND start_ts < ?", [f_dt, t_dt]).fetchone()
        if w and w[0]:
            wdays = con.execute("SELECT count(DISTINCT start_ts::DATE) FROM workouts WHERE start_ts >= ? AND start_ts < ?", [f_dt, t_dt]).fetchone()[0]
            items.append({"key": "workouts", "title": "Тренировки (Workout)", "unit": "сессий", "count": int(w[0]),
                          "daysWithData": int(wdays), "coveragePct": _r(100.0 * wdays / total_days, 0), "density": _r(w[0] / total_days, 2),
                          "lastRecord": analytics.iso_local(w[2]) if w[2] else None, "sources": ["Workout / WorkoutStatistics"],
                          "longestGapDays": None, "frequencyChangePct": None, "sourceOverlaps": 0})
    except Exception:
        pass
    items.sort(key=lambda x: -x["count"])
    return {"from": from_d.isoformat(), "to": to_d.isoformat(), "totalDays": total_days, "items": items,
            "notes": [
                "Общее количество записей не является показателем качества конкретной гипотезы.",
                "Наличие шагов не доказывает наличие HRV, сна или дыхания — смотрите покрытие по каждой метрике.",
                "Дни без записей не считаются нулевыми измерениями.",
            ]}


def day_detail(con, day_d, settings):
    feats = daily_features(con, day_d - timedelta(days=40), day_d)
    defs = [
        ("hrv", "HRV SDNN", "мс", 1), ("rhr", "Пульс в покое", "bpm", 0), ("sleep", "Сон", "мин", 0),
        ("steps", "Шаги", "шагов", 0), ("active", "Активная энергия", "ккал", 0),
        ("resp", "Частота дыхания", "вд/мин", 1), ("temp", "Температура запястья", "°C", 2),
        ("spo2", "SpO₂", "%", 1), ("load", "Нагрузка", "у.е.", 0),
    ]
    metrics = []
    for key, label, unit, nd in defs:
        mp = feats.get(key, {})
        v = mp.get(day_d.isoformat())
        base = _base(mp, day_d) if v is not None else None
        z = _r((v - base["median"]) / (1.4826 * base["mad"]), 2) if base and v is not None else None
        metrics.append({"key": key, "label": label, "value": _r(v, nd) if v is not None else None, "unit": unit,
                        "z": z, "available": v is not None,
                        "baseline": {"low": _r(base["low"], nd), "high": _r(base["high"], nd), "median": _r(base["median"], nd)} if base else None})
    night = con.execute("""SELECT date, total_asleep_min, efficiency_pct, deep_min, core_min, rem_min, awake_min, inbed_min, bedtime, wake_ts
                           FROM sleep_nights WHERE date = ?""", [day_d]).fetchone()
    sleep = None
    if night:
        sleep = {"date": night[0].isoformat(), "totalAsleepMin": _r(night[1], 1), "efficiencyPct": _r(night[2], 1),
                 "deepMin": _r(night[3], 1), "coreMin": _r(night[4], 1), "remMin": _r(night[5], 1),
                 "awakeMin": _r(night[6], 1), "inbedMin": _r(night[7], 1),
                 "bedtime": analytics.iso_local(night[8]), "wakeTime": analytics.iso_local(night[9])}
    f_dt, t_dt = analytics._bounds(day_d, day_d)
    wrows = con.execute("SELECT id, title, start_ts, duration_min, distance_km, avg_hr FROM workouts WHERE start_ts >= ? AND start_ts < ? ORDER BY start_ts", [f_dt, t_dt]).fetchall()
    workouts = [{"id": w[0], "title": w[1], "start": analytics.iso_local(w[2]), "durationMin": _r(w[3], 1), "distanceKm": _r(w[4], 2), "avgHeartRate": _r(w[5], 0)} for w in wrows]
    return {"date": day_d.isoformat(), "metrics": metrics, "sleep": sleep, "workouts": workouts}


def system_report(system, from_d, to_d, ws, we, rec):
    hyps = system["hypotheses"]
    domains = system["domains"]
    main = hyps.get("main")
    simultaneous = [d for d in domains if d["availability"] and d["deviationZ"] is not None and abs(d["deviationZ"]) >= 0.8]
    changes = [{"title": d["title"], "value": d["value"], "unit": d["unit"], "directionText": d["directionText"], "z": d["deviationZ"]} for d in domains if d["availability"] and d["direction"] not in ("stable", "unknown")]
    watch = []
    if main:
        for r in main["support"]:
            if r.get("z") is not None and abs(r["z"]) >= 0.8:
                watch.append(f"{r.get('label')}: z {r['z']:+.1f}")
    for ep in system["seismograph"]["episodes"]:
        if ep["end"] == to_d.isoformat():
            watch.append(f"Совместное отклонение продолжается ({ep['days']} дн.): {', '.join(ep['metrics'])}")
    contradictions = []
    if main:
        contradictions = [f"{r.get('label')}: z {r['z']:+.1f}" for r in main["contradict"] if r.get("z") is not None]
    alternatives = main["alternatives"] if main else []
    analogs = system["analogs"]
    limitations = []
    if hyps.get("main") is None:
        limitations.append("Ни одна гипотеза не набрала минимального числа подтверждающих признаков в окне анализа.")
    limitations.append("Окно анализа — последние 7 дней выбранного периода; база — 28 дней до начала окна, исключая оцениваемый период.")
    limitations += system.get("limitations", [])
    return {
        "mainObservation": {"title": main["title"] if main else "Существенных отклонений не выявлено",
                            "text": main["verdict"] if main else "В последние 7 дней сочетание признаков, достаточное для гипотезы, не обнаружено.",
                            "level": main["levelLabel"] if main else "Наблюдение",
                            "triggered": bool(main)},
        "changes": changes, "simultaneous": [{"title": d["title"], "directionText": d["directionText"], "z": d["deviationZ"]} for d in simultaneous],
        "explanations": [{"id": h["id"], "title": h["title"], "level": h["levelLabel"], "verdict": h["verdict"], "persistenceDays": h["persistenceDays"]} for h in hyps.get("triggered", [])],
        "contradictions": contradictions, "alternatives": alternatives,
        "historicalContext": {"items": analogs.get("items", []), "caveat": analogs.get("caveat")},
        "watchlist": watch,
        "limitations": limitations,
        "analysisWindow": {"from": ws.isoformat(), "to": we.isoformat(), "days": (we - ws).days + 1},
        "engineVersion": ENGINE_VERSION,
        "recoveryStatus": "experimental" if rec.get("available") else "insufficient",
    }


def system_payload(con, from_d, to_d, settings):
    hist_start = from_d - timedelta(days=HISTORY_DAYS)
    feats = daily_features(con, hist_start, to_d)
    ws, we = _analysis_window(from_d, to_d)
    rec = analytics.compute_recovery(con, to_d, settings, history_days=min(365, max(120, (to_d - from_d).days + 30)))
    EV = {
        "hrv": _ev(feats, "hrv", "HRV SDNN", "мс", ws, we, 1),
        "rhr": _ev(feats, "rhr", "Пульс в покое", "bpm", ws, we, 0),
        "sleep": _ev(feats, "sleep", "Продолжительность сна", "мин", ws, we, 0),
        "steps": _ev(feats, "steps", "Шаги", "шагов/день", ws, we, 0),
        "load": _ev(feats, "load", "Нагрузка", "у.е.", ws, we, 1),
        "resp": _ev(feats, "resp", "Частота дыхания", "вд/мин", ws, we, 1),
        "temp": _ev(feats, "temp", "Температура запястья", "°C", ws, we, 2),
        "spo2": _ev(feats, "spo2", "SpO₂", "%", ws, we, 1),
        "hr": _ev(feats, "hr", "Средний пульс", "bpm", ws, we, 0),
        "walkingHR": _ev(feats, "walkingHR", "Пульс при ходьбе", "bpm", ws, we, 0),
        "vo2": _ev(feats, "vo2", "VO₂max", "ml/kg/min", ws, we, 1, min_points=4),
        "workout": _ev(feats, "workout_min", "Минуты тренировок", "мин", ws, we, 0),
        "midpoint": _ev(feats, "sleep_mid", "Середина сна", "мин", ws, we, 0, "clock"),
        "bedtime": _ev(feats, "sleep_bed", "Время засыпания", "мин", ws, we, 0, "clock"),
        "wake": _ev(feats, "sleep_wake", "Время пробуждения", "мин", ws, we, 0, "clock"),
        "sleep_eff": _ev(feats, "sleep_eff", "Эффективность сна", "%", ws, we, 1),
    }
    EV["workout_min"] = EV["workout"]
    z_from = max(feats["_from"] + timedelta(days=BASE_DAYS), from_d - timedelta(days=120))
    z_maps = {k: _daily_z(feats[k], z_from, to_d) for k in ("hrv", "rhr", "sleep", "steps", "load", "resp")}
    z_maps["temp"] = _daily_z(feats["temp"], z_from, to_d)
    z_maps["spo2"] = _daily_z(feats["spo2"], z_from, to_d)
    streaks = {
        "hrv_low": _streak(feats["hrv"], z_maps["hrv"], 0.7, -1, to_d),
        "rhr_high": _streak(feats["rhr"], z_maps["rhr"], 0.7, 1, to_d),
        "sleep_low": _streak(feats["sleep"], z_maps["sleep"], 0.5, -1, to_d),
        "sleep_high": _streak(feats["sleep"], z_maps["sleep"], 0.5, 1, to_d),
        "steps_high": _streak(feats["steps"], z_maps["steps"], 0.8, 1, to_d),
        "load_high": _streak(feats["load"], z_maps["load"], 0.7, 1, to_d),
        "resp_high": _streak(feats["resp"], z_maps["resp"], 0.7, 1, to_d),
        "resp_low": _streak(feats["resp"], z_maps["resp"], 0.7, -1, to_d),
    }
    vws = max(from_d, to_d - timedelta(days=27))
    var_stats = {k: _var_stat(feats[k], vws, to_d) for k in ("hrv", "rhr", "sleep")}
    domains = build_domains(feats, EV, streaks, rec, var_stats, settings, from_d, to_d, ws, we)
    analogs = historical_analogs(feats, z_maps, from_d, to_d, ws, we)
    hypotheses = build_hypotheses(EV, streaks, var_stats, domains, analogs, feats, z_maps, from_d, to_d, ws, we, rec)
    pws, pwe = ws - timedelta(days=ANALYSIS_DAYS), ws - timedelta(days=1)
    fp_axes = []
    for k, label in [("hrv", "HRV"), ("rhr", "Пульс покоя"), ("sleep", "Сон"), ("steps", "Шаги"), ("load", "Нагрузка"), ("resp", "Дыхание"), ("temp", "Темп. запястья")]:
        curst = window_stat(feats[k], ws, we)
        prevst = window_stat(feats[k], pws, pwe)
        fp_axes.append({"key": k, "label": label,
                        "current": curst.get("z") if curst.get("available") and curst.get("z") is not None else None,
                        "previous": prevst.get("z") if prevst.get("available") and prevst.get("z") is not None else None})
    seismograph = build_seismograph(z_maps, from_d, to_d)
    changepoints = build_changepoints(feats, from_d, to_d)
    lagm = build_lag_matrix(feats, from_d, to_d)
    constellation = build_constellation(feats, EV, from_d, to_d)
    phase = build_phase_space(z_maps, from_d, to_d)
    river = build_river(con, from_d, to_d, feats, settings, rec=rec)
    sections = {
        "cardio": build_cardio_section(con, feats, EV, z_maps, streaks, var_stats, from_d, to_d, ws, we),
        "sleep": build_sleep_section(con, feats, EV, var_stats, from_d, to_d, ws, we, settings),
        "activity": build_activity_section(con, feats, from_d, to_d),
        "recovery": build_recovery_section(con, feats, EV, streaks, from_d, to_d, ws, we, settings, rec=rec),
    }
    circadian = build_circadian(con, from_d, to_d)
    quality = data_quality(con, from_d, to_d)

    main = hypotheses["main"]
    if main:
        state = {"headline": main["title"], "text": main["verdict"], "direction": "attention" if main["level"] in ("sustained", "repeated") else "watch",
                 "level": main["levelLabel"], "asOf": to_d.isoformat(), "window": {"from": ws.isoformat(), "to": we.isoformat(), "days": (we - ws).days + 1}}
    else:
        deviating = [d for d in domains if d["availability"] and d["deviationZ"] is not None and abs(d["deviationZ"]) >= 1.0]
        known = [d for d in domains if d["availability"]]
        if len(known) < 3:
            state = {"headline": "Недостаточно данных", "text": "Для оценки состояния нужно больше данных: HRV, пульс покоя и сон минимум за несколько дней в окне и 28 дней истории до него.", "direction": "insufficient", "level": "Недостаточно данных", "asOf": to_d.isoformat(), "window": {"from": ws.isoformat(), "to": we.isoformat(), "days": (we - ws).days + 1}}
        elif deviating:
            state = {"headline": "Есть отдельные отклонения", "text": "Устойчивого сочетания признаков для гипотезы не найдено, но отдельные домены выходят за персональный диапазон: " + ", ".join(f"{d['title']} ({d['directionText']})" for d in deviating) + ".", "direction": "watch", "level": "Предварительное наблюдение", "asOf": to_d.isoformat(), "window": {"from": ws.isoformat(), "to": we.isoformat(), "days": (we - ws).days + 1}}
        else:
            state = {"headline": "В пределах привычного состояния", "text": "За последние 7 дней значимых отклонений от персональной нормы не выявлено.", "direction": "stable", "level": "Признаки не выявлены", "asOf": to_d.isoformat(), "window": {"from": ws.isoformat(), "to": we.isoformat(), "days": (we - ws).days + 1}}

    limitations = []
    for h in hypotheses["items"]:
        if h["level"] == "insufficient":
            limitations.append(f"Гипотеза «{h['title']}»: {', '.join(r.get('label','') for r in h['missing'][:3])} — недостаточно данных.")
    if analogs.get("reason"):
        limitations.append("Исторические аналоги: " + analogs["reason"] + ".")
    limitations.append("Все выводы — статистические наблюдения SALUS, не медицинские диагнозы.")

    system = {
        "engineVersion": ENGINE_VERSION, "generatedAt": analytics.iso_local(datetime.now(config.TZ).replace(tzinfo=None)),
        "period": {"from": from_d.isoformat(), "to": to_d.isoformat(), "days": (to_d - from_d).days + 1},
        "analysisWindow": {"from": ws.isoformat(), "to": we.isoformat(), "days": (we - ws).days + 1},
        "baselineWindow": {"from": (ws - timedelta(days=BASE_DAYS)).isoformat(), "to": (ws - timedelta(days=1)).isoformat(), "days": BASE_DAYS, "minPoints": BASE_MIN_POINTS},
        "state": state, "domains": domains, "hypotheses": hypotheses, "analogs": analogs,
        "fingerprint": {"axes": fp_axes, "method": "z текущего окна (последние 7 дней) и предыдущего равного окна относительно базы, исключающей оцениваемые периоды.", "currentWindow": {"from": ws.isoformat(), "to": we.isoformat()}, "previousWindow": {"from": pws.isoformat(), "to": pwe.isoformat()}},
        "seismograph": seismograph, "changepoints": changepoints, "lagMatrix": lagm,
        "constellation": constellation, "phaseSpace": phase, "river": river,
        "sections": sections, "circadian": circadian, "quality": quality,
        "recovery": {"score": rec.get("score"), "available": rec.get("available"), "reason": rec.get("reason"), "version": rec.get("version"),
                     "formula": rec.get("formula"), "caveat": rec.get("caveat"), "experimental": True},
        "limitations": limitations,
        "methods": {
            "baseline": "rolling median ± 1.4826·MAD, 28 дней до окна (минимум 8 значений), исключая оцениваемый период",
            "analysisWindow": "последние 7 дней выбранного периода",
            "zscore": "z = (среднее окна − медиана базы) / (1.4826·MAD)",
            "hypotheses": "детерминированные правила по z и последовательностям дней; уровни доказательности описаны в design/PHYSIOLOGICAL_ENGINE.md",
        },
    }
    system["report"] = system_report(system, from_d, to_d, ws, we, rec)
    return system


def barcode_payload(con, to_d, days=180):
    """Biological Barcode over a local long window (independent of global period)."""
    try:
        min_d = con.execute("SELECT min(start_ts)::DATE FROM records").fetchone()[0]
    except Exception:
        min_d = None
    from_d = to_d - timedelta(days=days - 1)
    if min_d and from_d < min_d:
        from_d = min_d
    feats = daily_features(con, from_d - timedelta(days=60), to_d)
    z_from = max(from_d, feats["_from"] + timedelta(days=BASE_DAYS))
    days_list = [d.isoformat() for d in date_range(from_d, to_d)]
    tracks = []
    for key, label in (("hrv", "HRV"), ("rhr", "Пульс покоя"), ("sleep", "Сон"), ("steps", "Шаги"), ("load", "Нагрузка"), ("resp", "Дыхание")):
        zm = _daily_z(feats[key], z_from, to_d)
        tracks.append({"key": key, "label": label, "values": [_r(zm.get(d), 2) for d in days_list]})
    tracks = [t for t in tracks if any(v is not None for v in t["values"])]
    return {"from": from_d.isoformat(), "to": to_d.isoformat(), "days": days_list, "tracks": tracks, "windowDays": (to_d - from_d).days + 1,
            "method": "Дневные z относительно предыдущей 28-дневной базы (без текущего дня). Локальное окно не зависит от глобального периода выбора дат.",
            "caveat": "Для длинных рядов данные прореживаются только при отрисовке; отсутствие данных показано серым, не нулём."}
