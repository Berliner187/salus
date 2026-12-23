import csv
import hashlib
import math
import os
import shutil
import zipfile
from collections import defaultdict
from datetime import datetime, timedelta
from pathlib import Path

import duckdb
from lxml import etree

from . import catalog, config, store
from .timeutil import epoch_of, parse_apple_dt, to_local_naive

WORKOUT_TITLES = {
    "Running": "Бег",
    "Walking": "Ходьба",
    "Cycling": "Велосипед",
    "Swimming": "Плавание",
    "Hiking": "Поход",
    "TraditionalStrengthTraining": "Силовая тренировка",
    "FunctionalStrengthTraining": "Функциональная силовая",
    "HighIntensityIntervalTraining": "HIIT",
    "Yoga": "Йога",
    "Pilates": "Пилатес",
    "Elliptical": "Эллиптический тренажёр",
    "Rowing": "Гребля",
    "CoreTraining": "Тренировка кора",
    "Dance": "Танцы",
    "StairClimbing": "Лестница",
    "MixedCardio": "Кардио",
    "Other": "Другое",
}

SLEEP_STAGE = {
    "HKCategoryValueSleepAnalysisInBed": "inbed",
    "HKCategoryValueSleepAnalysisAsleep": "asleep",
    "HKCategoryValueSleepAnalysisAsleepUnspecified": "asleep",
    "HKCategoryValueSleepAnalysisAsleepCore": "core",
    "HKCategoryValueSleepAnalysisAsleepDeep": "deep",
    "HKCategoryValueSleepAnalysisAsleepREM": "rem",
    "HKCategoryValueSleepAnalysisAwake": "awake",
}

STAGE_PRIORITY = ["deep", "rem", "core", "asleep", "awake"]
DETAILED = {"deep", "rem", "core"}


class ImportError_(Exception):
    def __init__(self, code, message, details=None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.details = details


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def validate_upload(path: Path):
    """Returns dict(kind='zip'|'xml', ...) or raises ImportError_."""
    if path.stat().st_size == 0:
        raise ImportError_("file_required", "Файл пустой")
    with open(path, "rb") as f:
        head = f.read(64).lstrip()
    if head.startswith(b"PK"):
        try:
            zf = zipfile.ZipFile(path)
            with zf:
                xml_name = _find_export_xml(zf)
                if not xml_name:
                    raise ImportError_("not_health_export", "В архиве не найден XML выгрузки Apple Health (export.xml / экспорт.xml)")
                total = sum(i.file_size for i in zf.infolist())
                limit = config.MAX_UPLOAD_MB * 1024 * 1024 * 4 if config.MAX_UPLOAD_MB > 0 else 32 * 1024 ** 3
                if total > limit:
                    raise ImportError_("too_large", "Распакованный архив превышает допустимый размер")
                # try reading the first KB of export.xml
                with zf.open(xml_name) as fh:
                    sample = fh.read(2048)
                if b"<HealthData" not in sample and b"<?xml" not in sample:
                    raise ImportError_("not_health_export", "XML не похож на выгрузку Apple Health")
        except zipfile.BadZipFile:
            raise ImportError_("not_health_export", "Файл не является корректным ZIP-архивом")
        except ImportError_:
            raise
        except Exception as exc:
            raise ImportError_("not_health_export", f"Не удалось прочитать архив: {exc}")
        return {"kind": "zip", "xml_name": xml_name}
    if head.startswith(b"<?xml") or head.startswith(b"<HealthData"):
        return {"kind": "xml", "xml_name": "export.xml"}
    raise ImportError_("not_health_export", "Ожидается export.zip из Apple Health или export.xml")


def _find_export_xml(zf):
    """Find the main Apple Health XML. Russian-locale iOS names it «экспорт.xml»,
    older versions use «export.xml»; export_cda.xml is a secondary CDA file."""
    names = [n for n in zf.namelist() if n.lower().endswith(".xml") and not n.startswith("__MACOSX")]
    ordered = []
    for cand in ("export.xml", "apple_health_export/export.xml"):
        if cand in names:
            ordered.append(cand)
    top = sorted([n for n in names if n.count("/") <= 2 and n not in ordered],
                 key=lambda n: (n.lower().endswith("export_cda.xml"), len(n)))
    ordered += top
    for n in ordered:
        try:
            with zf.open(n) as fh:
                sample = fh.read(2048)
            if b"HealthData" in sample:
                return n
        except Exception:
            continue
    return None


def _fmt(dt):
    return dt.strftime("%Y-%m-%d %H:%M:%S") if dt else ""


def _csv_open(path: Path, header):
    fh = open(path, "w", newline="", encoding="utf-8")
    w = csv.writer(fh, quoting=csv.QUOTE_MINIMAL, lineterminator="\n")
    w.writerow(header)
    return fh, w


def _close(fh):
    try:
        fh.close()
    except Exception:
        pass


def _local_iso_from_gpx(s):
    if not s:
        return None, None
    s = s.strip()
    try:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=config.TZ)
        local = to_local_naive(dt)
        return local, int(dt.timestamp())
    except ValueError:
        return None, None


def _parse_gpx(zf, zp_name, route_id, start_ts, end_ts):
    points = []
    try:
        with zf.open(zp_name) as fh:
            idx = 0
            last_local = None
            last_epoch = None
            for _event, elem in etree.iterparse(fh, events=("end",), resolve_entities=False):
                tag = elem.tag.split("}")[-1] if isinstance(elem.tag, str) else ""
                if tag != "trkpt":
                    continue
                lat = elem.get("lat")
                lon = elem.get("lon")
                if lat is None or lon is None:
                    elem.clear()
                    continue
                ele = None
                ts_local = None
                ts_epoch = None
                for child in elem:
                    ctag = child.tag.split("}")[-1] if isinstance(child.tag, str) else ""
                    if ctag == "ele" and child.text:
                        try:
                            ele = float(child.text)
                        except ValueError:
                            ele = None
                    elif ctag == "time" and child.text:
                        ts_local, ts_epoch = _local_iso_from_gpx(child.text)
                if ts_local is None:
                    ts_local = last_local
                    ts_epoch = last_epoch
                else:
                    last_local, last_epoch = ts_local, ts_epoch
                try:
                    points.append((route_id, idx, float(lat), float(lon), ele, ts_local, ts_epoch))
                except ValueError:
                    pass
                idx += 1
                elem.clear()
                while elem.getprevious() is not None:
                    del elem.getparent()[0]
    except Exception:
        return []
    return points


def _union_minutes(intervals):
    if not intervals:
        return 0.0, []
    merged = []
    for s, e in sorted(intervals):
        if e <= s:
            continue
        if merged and s <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(merged[-1][1], e))
        else:
            merged.append((s, e))
    total = sum((e - s).total_seconds() / 60.0 for s, e in merged)
    return total, merged


def _subtract(intervals, occupied):
    out = []
    for s, e in intervals:
        pieces = [(s, e)]
        for os_, oe in occupied:
            nxt = []
            for ps, pe in pieces:
                if oe <= ps or os_ >= pe:
                    nxt.append((ps, pe))
                else:
                    if os_ > ps:
                        nxt.append((ps, os_))
                    if oe < pe:
                        nxt.append((oe, pe))
            pieces = nxt
            if not pieces:
                break
        out.extend(pieces)
    return out


# A gap longer than this between consecutive sleep records splits one episode
# into separate sleep episodes (late-evening sleep vs. a daytime nap, or two
# separate nights). Previously records were grouped by the wake date alone,
# which merged unrelated episodes across a noon boundary and inflated
# time-in-bed (efficiency 18–36% instead of 85–95%).
SLEEP_EPISODE_GAP_MIN = 60
# Midday episodes shorter than this are treated as naps, not as night sleep.
NAP_MIN_SPAN_MIN = 150
NAP_ASLEEP_MAX_MIN = 120


def _clk(minutes):
    """Clock minutes since noon (0 = 12:00, 720 = 00:00, 780 = 01:00).

    Using noon as the wrap point keeps late-evening and early-morning times
    contiguous for linear statistics (the same convention is used in engine.py).
    """
    return (minutes - 720) % 1440


def _episode_night_date(start, end):
    """Assign an episode to the morning it belongs to by its midpoint.

    A sleep episode finishing after noon (late sleeper) stays with the date it
    started, while an evening-to-morning night is attributed to the wake date.
    """
    mid = start + (end - start) / 2
    return mid.date() + timedelta(days=1) if mid.hour >= 12 else mid.date()


def _split_episodes(records):
    """Cluster one source's records into contiguous sleep episodes."""
    recs = sorted((r for r in records if r["end"] > r["start"] and r["stage"] != "unknown"), key=lambda r: r["start"])
    episodes = []
    cur = []
    cur_end = None
    for r in recs:
        if cur and (r["start"] - cur_end).total_seconds() / 60.0 > SLEEP_EPISODE_GAP_MIN:
            episodes.append(cur)
            cur = []
            cur_end = None
        cur.append(r)
        cur_end = r["end"] if cur_end is None or r["end"] > cur_end else cur_end
    if cur:
        episodes.append(cur)
    return episodes


def _summarize_episode(recs, source):
    all_intervals = [(r["start"], r["end"]) for r in recs]
    bedtime = min(s for s, _ in all_intervals)
    wake = max(e for _, e in all_intervals)
    by_stage = defaultdict(list)
    for r in recs:
        by_stage[r["stage"]].append((r["start"], r["end"]))

    occupied = []
    segments = []
    stage_minutes = {k: 0.0 for k in ("deep", "rem", "core", "asleep", "awake")}
    for st in STAGE_PRIORITY:
        merged = _union_minutes(by_stage.get(st, []))[1]
        pieces = _subtract(merged, occupied)
        for ps, pe in pieces:
            if pe > ps:
                stage_minutes[st] += (pe - ps).total_seconds() / 60.0
                segments.append((ps, pe, st))
        occupied.extend(merged)
    segments.sort(key=lambda x: x[0])

    inbed_union, _ = _union_minutes(by_stage.get("inbed", []))
    span = (wake - bedtime).total_seconds() / 60.0
    # If explicit InBed intervals exist and cover the episode, use their union;
    # otherwise the contiguous episode span is time in bed. Gaps between
    # separate episodes are never counted as time in bed.
    inbed_min = inbed_union if inbed_union > 0 else span
    total_asleep = sum(stage_minutes[k] for k in ("deep", "rem", "core", "asleep"))
    efficiency = min(100.0, max(0.0, 100.0 * total_asleep / inbed_min)) if inbed_min > 0 else 0.0
    mid = bedtime + (wake - bedtime) / 2
    mid_min = mid.hour * 60 + mid.minute + mid.second / 60.0
    is_nap = span <= NAP_MIN_SPAN_MIN and total_asleep <= NAP_ASLEEP_MAX_MIN and 10 * 60 <= mid_min < 17 * 60
    return {
        "date": _episode_night_date(bedtime, wake),
        "bedtime": bedtime, "wake": wake,
        "total": total_asleep, "deep": stage_minutes["deep"], "rem": stage_minutes["rem"],
        "core": stage_minutes["core"], "asleep": stage_minutes["asleep"], "awake": stage_minutes["awake"],
        "inbed": inbed_min, "efficiency": efficiency, "source": source,
        "detailed": stage_minutes["deep"] + stage_minutes["rem"] + stage_minutes["core"],
        "is_nap": is_nap, "segments": segments,
    }


def _build_nights(sleep_records):
    by_source = defaultdict(list)
    for r in sleep_records:
        if r.get("stage") == "unknown":
            continue
        by_source[r.get("source") or "unknown"].append(r)

    # Build episodes per source, choose the most detailed source per night.
    per_night = defaultdict(list)
    for source, recs in by_source.items():
        for ep in _split_episodes(recs):
            summary = _summarize_episode(ep, source)
            if summary["total"] < 5 or summary["is_nap"]:
                continue
            per_night[summary["date"]].append(summary)

    nights = []
    stages_rows = []
    for date_, episodes in sorted(per_night.items()):
        sources = {e["source"] for e in episodes}
        chosen_source = max(sources, key=lambda s: (
            sum(e["detailed"] for e in episodes if e["source"] == s),
            sum(e["total"] for e in episodes if e["source"] == s),
        ))
        chosen = [e for e in episodes if e["source"] == chosen_source]
        bedtime = min(e["bedtime"] for e in chosen)
        wake = max(e["wake"] for e in chosen)
        total_asleep = sum(e["total"] for e in chosen)
        inbed_min = sum(e["inbed"] for e in chosen)
        # Per-episode efficiency is additive-safe because gaps are excluded.
        efficiency = min(100.0, max(0.0, 100.0 * total_asleep / inbed_min)) if inbed_min > 0 else 0.0
        nights.append({
            "date": date_.isoformat(),
            "bedtime": bedtime,
            "wake": wake,
            "total": total_asleep,
            "deep": sum(e["deep"] for e in chosen),
            "rem": sum(e["rem"] for e in chosen),
            "core": sum(e["core"] for e in chosen),
            "asleep": sum(e["asleep"] for e in chosen),
            "awake": sum(e["awake"] for e in chosen),
            "inbed": inbed_min,
            "efficiency": efficiency,
            "sources": len(sources),
            "source": chosen_source,
        })
        for e in chosen:
            for ps, pe, st in e["segments"]:
                stages_rows.append((date_.isoformat(), ps, pe, st))
    return nights, stages_rows


def rebuild_sleep_nights_from_records(con):
    """Recompute sleep_nights / sleep_stages from raw records (derived data).

    Used as a one-time migration for datasets imported before the episode-aware
    sleep builder; returns (nights_count, stages_count).
    """
    rows = con.execute(
        "SELECT source, start_ts, end_ts, value_text FROM records "
        "WHERE type = 'HKCategoryTypeIdentifierSleepAnalysis' OR slug = 'sleepAnalysis'"
    ).fetchall()
    records = [{"source": r[0], "start": r[1], "end": r[2], "stage": r[3] or "unknown"} for r in rows]
    nights, stages = _build_nights(records)
    con.execute("DELETE FROM sleep_stages")
    con.execute("DELETE FROM sleep_nights")
    for n in nights:
        con.execute(
            "INSERT INTO sleep_nights VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            [n["date"], n["bedtime"], n["wake"], epoch_of(n["bedtime"]), epoch_of(n["wake"]),
             round(n["total"], 2), round(n["deep"], 2), round(n["core"], 2), round(n["rem"], 2),
             round(n["asleep"], 2), round(n["awake"], 2), round(n["inbed"], 2), round(n["efficiency"], 2),
             n["sources"], n["source"]],
        )
    for row in stages:
        con.execute("INSERT INTO sleep_stages VALUES (?,?,?,?)", [row[0], _fmt(row[1]), _fmt(row[2]), row[3]])
    return len(nights), len(stages)


def run_import(import_id, upload_path: Path, kind_info, report):
    """Runs in a worker thread. report is the import entry dict (mutated via store)."""
    tmp_dir = config.TMP_DIR / import_id
    db_path = store.dataset_path(import_id)
    fh_records = None
    try:
        tmp_dir.mkdir(parents=True, exist_ok=True)
        store.update_import(import_id, status="running", startedAt=store.now_iso(), progress={"phase": "parsing", "records": 0})
        csv_path = tmp_dir / "records.csv"
        fh_records, w_records = _csv_open(csv_path, [
            "type", "slug", "source", "unit", "raw_unit", "start_ts", "end_ts", "start_epoch", "value_num", "value_text",
        ])

        workouts = []
        summary_rows = []
        routes_rows = []
        route_points_csv = tmp_dir / "route_points.csv"
        fh_rp, w_rp = _csv_open(route_points_csv, ["route_id", "idx", "lat", "lon", "ele", "ts", "epoch"])
        sleep_records = []
        by_type = defaultdict(int)
        counts = {
            "recordsTotal": 0, "workouts": 0, "activitySummaries": 0, "routes": 0,
            "skipped": 0, "duplicates": 0, "sleepNights": 0, "ecgFiles": 0,
        }
        warnings = []
        seen_routes = set()
        last_progress = 0

        zf = None
        if kind_info["kind"] == "zip":
            zf = zipfile.ZipFile(upload_path)
            xml_stream_ctx = zf.open(kind_info["xml_name"])
            export_root = (kind_info["xml_name"].rsplit("/", 1)[0] + "/") if "/" in kind_info["xml_name"] else ""
            xml_names = set(zf.namelist())
        else:
            xml_stream_ctx = open(upload_path, "rb")
            export_root = ""
            xml_names = set()

        try:
            for _event, elem in etree.iterparse(xml_stream_ctx, events=("end",), resolve_entities=False, huge_tree=True):
                tag = elem.tag
                if not isinstance(tag, str):
                    continue
                if tag == "Record":
                    attrs = elem.attrib
                    typ = attrs.get("type") or ""
                    raw_value = attrs.get("value") or ""
                    unit = attrs.get("unit") or ""
                    source = attrs.get("sourceName") or ""
                    start_dt = parse_apple_dt(attrs.get("startDate"))
                    end_dt = parse_apple_dt(attrs.get("endDate") or attrs.get("startDate")) or start_dt
                    if start_dt is None:
                        counts["skipped"] += 1
                        elem.clear()
                        while elem.getprevious() is not None:
                            del elem.getparent()[0]
                        continue
                    start_l = to_local_naive(start_dt)
                    end_l = to_local_naive(end_dt) if end_dt else start_l
                    epoch = int(start_dt.timestamp())
                    slug = ""
                    value_num = None
                    value_text = None
                    canon_unit = unit
                    if typ == "HKCategoryTypeIdentifierSleepAnalysis":
                        slug = "sleepAnalysis"
                        value_text = SLEEP_STAGE.get(raw_value, "unknown")
                        sleep_records.append({"source": source, "start": start_l, "end": end_l, "stage": value_text})
                    elif typ == "HKCategoryTypeIdentifierAppleStandHour":
                        if "Stood" in raw_value:
                            slug = "standHours"
                            canon_unit = "h"
                            value_num = 1.0
                        else:
                            counts["skipped"] += 1
                    elif typ == "HKCategoryTypeIdentifierMindfulSession":
                        slug = "mindfulMinutes"
                        canon_unit = "min"
                        value_num = max(0.0, (end_l - start_l).total_seconds() / 60.0)
                    else:
                        m = catalog.BY_HK.get(typ)
                        if m is None:
                            counts["skipped"] += 1
                            value_text = raw_value
                        else:
                            slug = m.slug
                            try:
                                v = float(raw_value.replace(",", ".")) if raw_value not in ("", None) else None
                            except ValueError:
                                v = None
                            if v is None:
                                counts["skipped"] += 1
                                value_text = raw_value
                            else:
                                value_num = catalog.convert_value(slug, v, unit)
                                canon_unit = m.unit
                    w_records.writerow([
                        typ, slug, source, canon_unit, unit, _fmt(start_l), _fmt(end_l), epoch,
                        "" if value_num is None else repr(round(value_num, 6)),
                        value_text if value_text is not None else "",
                    ])
                    counts["recordsTotal"] += 1
                    key = slug or typ
                    by_type[key] += 1
                    if counts["recordsTotal"] - last_progress >= 25000:
                        last_progress = counts["recordsTotal"]
                        store.update_import(import_id, persist=False, progress={"phase": "parsing", "records": counts["recordsTotal"]})
                    elem.clear()
                    while elem.getprevious() is not None:
                        del elem.getparent()[0]
                elif tag == "Workout":
                    attrs = elem.attrib
                    raw_type = attrs.get("workoutActivityType") or "HKWorkoutActivityTypeOther"
                    short_type = raw_type.replace("HKWorkoutActivityType", "")
                    start_dt = parse_apple_dt(attrs.get("startDate"))
                    end_dt = parse_apple_dt(attrs.get("endDate")) or start_dt
                    if start_dt is not None:
                        start_l = to_local_naive(start_dt)
                        end_l = to_local_naive(end_dt) if end_dt else start_l
                        dur = _to_float(attrs.get("duration"))
                        dur_unit = (attrs.get("durationUnit") or "min").lower()
                        if dur is not None:
                            if dur_unit.startswith("hr"):
                                dur *= 60
                            elif dur_unit.startswith("s"):
                                dur /= 60.0
                        dist = _to_float(attrs.get("totalDistance"))
                        dist_unit = attrs.get("totalDistanceUnit") or ""
                        if dist is not None:
                            dist = _distance_to_km(dist, dist_unit)
                        energy = _to_float(attrs.get("totalEnergyBurned"))
                        energy_unit = (attrs.get("totalEnergyBurnedUnit") or "kcal").lower()
                        if energy is not None and energy_unit == "kj":
                            energy /= 4.184
                        avg_hr = max_hr = min_hr = None
                        for child in elem:
                            if not isinstance(child.tag, str):
                                continue
                            ctag = child.tag.split("}")[-1]
                            if ctag == "WorkoutStatistics":
                                stype = child.get("type") or ""
                                if stype == "HKQuantityTypeIdentifierHeartRate":
                                    avg_hr = _to_float(child.get("average"))
                                    max_hr = _to_float(child.get("maximum"))
                                    min_hr = _to_float(child.get("minimum"))
                                elif stype.startswith("HKQuantityTypeIdentifierDistance") and dist is None:
                                    dist = _to_float(child.get("sum"))
                                    if dist is not None:
                                        dist = _distance_to_km(dist, child.get("unit") or "")
                                elif stype == "HKQuantityTypeIdentifierActiveEnergyBurned" and energy is None:
                                    energy = _to_float(child.get("sum"))
                                    u = (child.get("unit") or "").lower()
                                    if energy is not None and u == "kj":
                                        energy /= 4.184
                        if dur is None:
                            dur = (end_l - start_l).total_seconds() / 60.0
                        workouts.append({
                            "idx": len(workouts) + 1,
                            "type": raw_type,
                            "title": WORKOUT_TITLES.get(short_type, short_type or "Тренировка"),
                            "source": attrs.get("sourceName") or "",
                            "start": start_l,
                            "end": end_l,
                            "epoch": int(start_dt.timestamp()),
                            "duration": dur,
                            "distance": dist,
                            "energy": energy,
                            "avg_hr": avg_hr,
                            "max_hr": max_hr,
                            "min_hr": min_hr,
                            "route_id": None,
                        })
                        counts["workouts"] += 1
                    elem.clear()
                    while elem.getprevious() is not None:
                        del elem.getparent()[0]
                elif tag == "ActivitySummary":
                    attrs = elem.attrib
                    d = attrs.get("dateComponents") or ""
                    if d:
                        date_str = d[:10]
                        summary_rows.append({
                            "date": date_str,
                            "active_energy": _to_float(attrs.get("activeEnergyBurned")),
                            "active_energy_goal": _to_float(attrs.get("activeEnergyBurnedGoal")),
                            "exercise_min": _to_float(attrs.get("appleExerciseTime")),
                            "exercise_goal": _to_float(attrs.get("appleExerciseTimeGoal")),
                            "stand_hours": _to_float(attrs.get("appleStandHours")),
                            "stand_goal": _to_float(attrs.get("appleStandHoursGoal")),
                        })
                        counts["activitySummaries"] += 1
                    elem.clear()
                    while elem.getprevious() is not None:
                        del elem.getparent()[0]
                elif tag == "WorkoutRoute":
                    attrs = elem.attrib
                    start_dt = parse_apple_dt(attrs.get("startDate"))
                    end_dt = parse_apple_dt(attrs.get("endDate")) or start_dt
                    ref = None
                    for child in elem:
                        if isinstance(child.tag, str) and child.tag.split("}")[-1] == "FileReference":
                            ref = child.get("path")
                            break
                    if ref and start_dt is not None:
                        route_id = "r_" + ref.rsplit("/", 1)[-1].replace(".gpx", "").replace(" ", "_")
                        zp_name = export_root + ref.lstrip("/")
                        if route_id not in seen_routes:
                            seen_routes.add(route_id)
                        start_l = to_local_naive(start_dt)
                        end_l = to_local_naive(end_dt) if end_dt else start_l
                        pts = []
                        if zf is not None and zp_name in xml_names:
                            pts = _parse_gpx(zf, zp_name, route_id, start_l, end_l)
                        else:
                            warnings.append("gpx_missing:" + route_id)
                        if pts:
                            for p in pts:
                                w_rp.writerow([
                                    p[0], p[1], f"{p[2]:.6f}", f"{p[3]:.6f}",
                                    "" if p[4] is None else f"{p[4]:.1f}",
                                    _fmt(p[5]) if p[5] else "",
                                    "" if p[6] is None else p[6],
                                ])
                            routes_rows.append({
                                "route_id": route_id,
                                "start": start_l,
                                "end": end_l,
                                "epoch": int(start_dt.timestamp()),
                                "points": len(pts),
                            })
                            counts["routes"] += 1
                    elem.clear()
                    while elem.getprevious() is not None:
                        del elem.getparent()[0]
        finally:
            try:
                xml_stream_ctx.close()
            except Exception:
                pass
            _close(fh_records)
            _close(fh_rp)
            if zf is not None:
                zf.close()
            else:
                pass

        if kind_info["kind"] == "zip" and xm_names_has_ecg(xml_names):
            counts["ecgFiles"] = sum(1 for n in xml_names if "electrocardiograms/" in n and n.endswith(".csv"))
            if counts["ecgFiles"]:
                warnings.append("ecg_not_supported")

        # ---- sleep ----
        store.update_import(import_id, persist=False, progress={"phase": "sleep", "records": counts["recordsTotal"]})
        nights, stage_rows = _build_nights(sleep_records)
        counts["sleepNights"] = len(nights)
        nights_csv = tmp_dir / "sleep_nights.csv"
        fh_n, w_n = _csv_open(nights_csv, [
            "date", "bedtime", "wake_ts", "bedtime_epoch", "wake_epoch", "total_asleep_min", "deep_min",
            "core_min", "rem_min", "asleep_unspecified_min", "awake_min", "inbed_min", "efficiency_pct",
            "source_count", "primary_source",
        ])
        for n in nights:
            w_n.writerow([
                n["date"], _fmt(n["bedtime"]), _fmt(n["wake"]), epoch_of(n["bedtime"]), epoch_of(n["wake"]),
                round(n["total"], 2), round(n["deep"], 2), round(n["core"], 2), round(n["rem"], 2),
                round(n["asleep"], 2), round(n["awake"], 2), round(n["inbed"], 2), round(n["efficiency"], 2),
                n["sources"], n["source"],
            ])
        _close(fh_n)
        stages_csv = tmp_dir / "sleep_stages.csv"
        fh_s, w_s = _csv_open(stages_csv, ["date", "start_ts", "end_ts", "stage"])
        for row in stage_rows:
            w_s.writerow([row[0], _fmt(row[1]), _fmt(row[2]), row[3]])
        _close(fh_s)

        # ---- match routes to workouts ----
        for w in workouts:
            best = None
            for r in routes_rows:
                diff = abs((r["epoch"] or 0) - w["epoch"])
                if diff <= 1800 and (best is None or diff < abs(best[0] - w["epoch"])):
                    best = (r["epoch"], r["route_id"])
            if best:
                w["route_id"] = best[1]

        workouts_csv = tmp_dir / "workouts.csv"
        fh_w, w_work = _csv_open(workouts_csv, [
            "id", "type", "title", "source", "start_ts", "end_ts", "start_epoch", "duration_min",
            "distance_km", "energy_kcal", "avg_hr", "max_hr", "min_hr", "route_id",
        ])
        for w in workouts:
            w_work.writerow([
                f"w{w['idx']}", w["type"], w["title"], w["source"], _fmt(w["start"]), _fmt(w["end"]),
                w["epoch"], _num(w["duration"]), _num(w["distance"]), _num(w["energy"]),
                _num(w["avg_hr"]), _num(w["max_hr"]), _num(w["min_hr"]), w["route_id"] or "",
            ])
        _close(fh_w)

        summaries_csv = tmp_dir / "activity_summary.csv"
        fh_as, w_as = _csv_open(summaries_csv, [
            "date", "active_energy", "active_energy_goal", "exercise_min", "exercise_goal", "stand_hours", "stand_goal",
        ])
        for s in summary_rows:
            w_as.writerow([
                s["date"], _num(s["active_energy"]), _num(s["active_energy_goal"]), _num(s["exercise_min"]),
                _num(s["exercise_goal"]), _num(s["stand_hours"]), _num(s["stand_goal"]),
            ])
        _close(fh_as)

        routes_csv = tmp_dir / "routes.csv"
        fh_r, w_r = _csv_open(routes_csv, ["route_id", "start_ts", "end_ts", "start_epoch", "point_count"])
        for r in routes_rows:
            w_r.writerow([r["route_id"], _fmt(r["start"]), _fmt(r["end"]), r["epoch"], r["points"]])
        _close(fh_r)

        # ---- build DuckDB dataset ----
        store.update_import(import_id, persist=False, progress={"phase": "building", "records": counts["recordsTotal"]})
        if db_path.exists():
            db_path.unlink()
        con = duckdb.connect(str(db_path))
        try:
            _build_db(con, tmp_dir, counts)
        finally:
            con.close()

        # verify + activate
        con = duckdb.connect(str(db_path), read_only=True)
        try:
            raw_total = con.execute("SELECT count(*) FROM records").fetchone()[0]
            period = con.execute("SELECT min(start_ts), max(end_ts) FROM records").fetchone()
        finally:
            con.close()

        counts["recordsStored"] = raw_total
        counts["byType"] = dict(sorted(by_type.items(), key=lambda kv: -kv[1])[:40])
        store.update_import(
            import_id, status="succeeded", finishedAt=store.now_iso(),
            counts=counts, warnings=warnings,
            period={"from": period[0].date().isoformat() if period and period[0] else None,
                    "to": period[1].date().isoformat() if period and period[1] else None},
            progress={"phase": "done", "records": counts["recordsTotal"]},
        )
        activate_with_gc(import_id)
    except Exception as exc:
        if isinstance(exc, etree.XMLSyntaxError):
            code = "invalid_xml"
            msg = f"Некорректный XML: {exc.msg}"
            details = {"line": exc.lineno, "column": exc.offset}
        elif isinstance(exc, ImportError_):
            code, msg, details = exc.code, exc.message, exc.details
        else:
            code, msg, details = "import_failed", f"Ошибка импорта: {exc}", None
        store.update_import(
            import_id, status="failed", finishedAt=store.now_iso(),
            error={"code": code, "message": msg, **({"details": details} if details else {})},
        )
        try:
            if db_path.exists():
                db_path.unlink()
        except Exception:
            pass
    finally:
        # remove uploaded archive and tmp files
        try:
            if upload_path.exists():
                upload_path.unlink()
        except Exception:
            pass
        shutil.rmtree(tmp_dir, ignore_errors=True)
        try:
            (config.TMP_DIR / f"{import_id}.upload").unlink(missing_ok=True)
        except Exception:
            pass


def xm_names_has_ecg(names):
    return any("electrocardiograms/" in n and n.endswith(".csv") for n in names)


def activate_with_gc(import_id):
    """Activate dataset and keep active + previous generations."""
    state = store.read_state()
    old_active = state.get("active")
    old_previous = state.get("previous")
    store.activate(import_id)
    keep = {import_id, old_active}
    for p in config.DATASETS_DIR.glob("*.duckdb"):
        if p.stem not in keep:
            try:
                p.unlink()
            except Exception:
                pass


def _num(v):
    if v is None:
        return ""
    return repr(round(float(v), 6))


def _to_float(v):
    if v is None or v == "":
        return None
    try:
        return float(str(v).replace(",", "."))
    except ValueError:
        return None


def _distance_to_km(value, unit):
    u = (unit or "").lower()
    if u in ("m", "meter", "meters"):
        return value / 1000.0
    if u in ("mi", "mile", "miles"):
        return value * 1.609344
    if u == "yd":
        return value * 0.0009144
    return value


def _copy(con, table, path):
    if not path.exists():
        return
    con.execute(f"COPY {table} FROM '{str(path).replace(chr(39), chr(39)*2)}' (FORMAT CSV, HEADER true)")


def _build_db(con, tmp_dir: Path, counts):
    con.execute("""
        CREATE TABLE records_raw(
            type VARCHAR, slug VARCHAR, source VARCHAR, unit VARCHAR, raw_unit VARCHAR,
            start_ts TIMESTAMP, end_ts TIMESTAMP, start_epoch BIGINT,
            value_num DOUBLE, value_text VARCHAR
        )
    """)
    con.execute("""
        CREATE TABLE workouts(
            id VARCHAR, type VARCHAR, title VARCHAR, source VARCHAR,
            start_ts TIMESTAMP, end_ts TIMESTAMP, start_epoch BIGINT,
            duration_min DOUBLE, distance_km DOUBLE, energy_kcal DOUBLE,
            avg_hr DOUBLE, max_hr DOUBLE, min_hr DOUBLE, route_id VARCHAR
        )
    """)
    con.execute("""
        CREATE TABLE activity_summary(
            date DATE, active_energy DOUBLE, active_energy_goal DOUBLE,
            exercise_min DOUBLE, exercise_goal DOUBLE, stand_hours DOUBLE, stand_goal DOUBLE
        )
    """)
    con.execute("""
        CREATE TABLE routes(
            route_id VARCHAR, start_ts TIMESTAMP, end_ts TIMESTAMP, start_epoch BIGINT, point_count INTEGER
        )
    """)
    con.execute("""
        CREATE TABLE route_points(
            route_id VARCHAR, idx INTEGER, lat DOUBLE, lon DOUBLE, ele DOUBLE, ts TIMESTAMP, epoch BIGINT
        )
    """)
    con.execute("""
        CREATE TABLE sleep_nights(
            date DATE, bedtime TIMESTAMP, wake_ts TIMESTAMP, bedtime_epoch BIGINT, wake_epoch BIGINT,
            total_asleep_min DOUBLE, deep_min DOUBLE, core_min DOUBLE, rem_min DOUBLE,
            asleep_unspecified_min DOUBLE, awake_min DOUBLE, inbed_min DOUBLE,
            efficiency_pct DOUBLE, source_count INTEGER, primary_source VARCHAR
        )
    """)
    con.execute("""
        CREATE TABLE sleep_stages(
            date DATE, start_ts TIMESTAMP, end_ts TIMESTAMP, stage VARCHAR
        )
    """)

    _copy(con, "records_raw", tmp_dir / "records.csv")
    _copy(con, "workouts", tmp_dir / "workouts.csv")
    _copy(con, "activity_summary", tmp_dir / "activity_summary.csv")
    _copy(con, "routes", tmp_dir / "routes.csv")
    _copy(con, "route_points", tmp_dir / "route_points.csv")
    _copy(con, "sleep_nights", tmp_dir / "sleep_nights.csv")
    _copy(con, "sleep_stages", tmp_dir / "sleep_stages.csv")

    raw_count = con.execute("SELECT count(*) FROM records_raw").fetchone()[0]
    con.execute("""
        CREATE TABLE records AS
        SELECT row_number() OVER () AS id, type, slug, source, unit, raw_unit,
               start_ts, end_ts, start_epoch, value_num, value_text
        FROM (SELECT DISTINCT type, slug, source, unit, raw_unit, start_ts, end_ts, start_epoch, value_num, value_text FROM records_raw)
    """)
    distinct_count = con.execute("SELECT count(*) FROM records").fetchone()[0]
    counts["duplicates"] = int(raw_count - distinct_count)
    con.execute("DROP TABLE records_raw")
    con.execute("CREATE INDEX idx_records_slug_start ON records(slug, start_ts)")
    con.execute("CREATE INDEX idx_records_type_start ON records(type, start_ts)")
    con.execute("CREATE INDEX idx_workouts_start ON workouts(start_ts)")
    con.execute("CREATE INDEX idx_sleep_date ON sleep_nights(date)")
    con.execute("CREATE TABLE IF NOT EXISTS _meta (key VARCHAR PRIMARY KEY, value VARCHAR)")
    con.execute("INSERT OR REPLACE INTO _meta VALUES ('sleep_builder', '2')")
