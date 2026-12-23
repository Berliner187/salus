#!/usr/bin/env python3
"""Generate a synthetic Apple Health export.zip for SALUS tests and local demo.

All data is synthetic. Usage:
  python3 tests/fixtures/gen_fixture.py --out /tmp/export.zip --days 75
"""
import argparse
import math
import random
import zipfile
from datetime import date, datetime, time, timedelta
from xml.sax.saxutils import escape


def fmt(dt):
    return dt.strftime("%Y-%m-%d %H:%M:%S") + " +0300"


def attrs(d):
    return " ".join(f'{k}="{escape(str(v), {chr(34): "&quot;"})}"' for k, v in d.items())


def gpx_for(points):
    rows = []
    for lat, lon, ele, t in points:
        rows.append(f'<trkpt lat="{lat:.6f}" lon="{lon:.6f}"><ele>{ele:.1f}</ele><time>{t.strftime("%Y-%m-%dT%H:%M:%SZ")}</time></trkpt>')
    return ('<?xml version="1.0" encoding="UTF-8"?>\n'
            '<gpx version="1.1" creator="SALUS fixture" xmlns="http://www.topografix.com/GPX/1/1">'
            '<trk><name>Synthetic route</name><trkseg>' + "".join(rows) + '</trkseg></trk></gpx>')


def generate(out_path, days=75, end_date=None, seed=7):
    rnd = random.Random(seed)
    end = end_date or date.today()
    start = end - timedelta(days=days - 1)
    lines = []
    gpx_files = {}
    routes = []

    def add(xml):
        lines.append(xml)

    def record(rtype, source, unit, value, start_dt, end_dt=None, device="Apple Watch"):
        add(f"<Record {attrs({'type': rtype, 'sourceName': source, 'sourceVersion': '10.4', 'unit': unit, 'creationDate': fmt(end_dt or start_dt), 'startDate': fmt(start_dt), 'endDate': fmt(end_dt or start_dt), 'value': value})}/>")

    def rec_dt(rtype, source, unit, value, start_dt, end_dt=None):
        record(rtype, source, unit, value, start_dt, end_dt)

    def day_dt(d, h, m=0):
        return datetime(d.year, d.month, d.day, h, m, 0)

    sum_active = {}
    sum_exercise = {}
    sum_stand = {}

    # ---- workouts & routes ----
    workout_route_keys = []
    workout_windows = {}
    for i in range(days):
        d = start + timedelta(days=i)
        plan = []
        if d.weekday() in (1, 3):  # Tue, Thu — running
            plan.append(("Running", "HKWorkoutActivityTypeRunning", time(18, 30), rnd.randint(32, 55), "run"))
        if d.weekday() == 6:       # Sunday — cycling
            plan.append(("Cycling", "HKWorkoutActivityTypeCycling", time(10, 0), rnd.randint(55, 95), "ride"))
        if d.weekday() == 5 and i % 2 == 0:  # Saturday — walking
            plan.append(("Walking", "HKWorkoutActivityTypeWalking", time(9, 0), rnd.randint(35, 55), "walk"))
        for title, wtype, t0, dur_min, kind in plan:
            s = day_dt(d, t0.hour, t0.minute) + timedelta(minutes=rnd.randint(-10, 10))
            e = s + timedelta(minutes=dur_min)
            workout_windows.setdefault(d, []).append((s - timedelta(minutes=8), e + timedelta(minutes=8)))
            if kind == "run":
                speed = rnd.uniform(8.8, 11.2); energy_per_min = rnd.uniform(9.0, 11.5)
            elif kind == "ride":
                speed = rnd.uniform(21.0, 27.0); energy_per_min = rnd.uniform(6.0, 8.5)
            else:
                speed = rnd.uniform(4.6, 5.4); energy_per_min = rnd.uniform(3.6, 4.6)
            dist = dur_min / 60.0 * speed
            energy = dur_min * energy_per_min
            avg_hr = {"run": rnd.randint(148, 166), "ride": rnd.randint(126, 146), "walk": rnd.randint(96, 112)}[kind]
            min_hr = avg_hr - rnd.randint(18, 30)
            max_hr = avg_hr + rnd.randint(10, 22)
            add(f"<Workout {attrs({'workoutActivityType': wtype, 'duration': f'{dur_min:.4f}', 'durationUnit': 'min', 'totalDistance': f'{dist:.4f}', 'totalDistanceUnit': 'km', 'totalEnergyBurned': f'{energy:.2f}', 'totalEnergyBurnedUnit': 'kcal', 'sourceName': 'Apple Watch', 'sourceVersion': '10.4', 'creationDate': fmt(e), 'startDate': fmt(s), 'endDate': fmt(e)})}>")
            add(f"<WorkoutStatistics {attrs({'type': 'HKQuantityTypeIdentifierHeartRate', 'startDate': fmt(s), 'endDate': fmt(e), 'average': f'{avg_hr:.1f}', 'minimum': f'{min_hr:.1f}', 'maximum': f'{max_hr:.1f}', 'sum': f'{avg_hr * dur_min:.1f}', 'unit': 'count/min'})}/>")
            add('<MetadataEntry key="HKIndoorWorkout" value="0"/>')
            add('</Workout>')
            # HR samples during workout (1/min)
            n_samples = min(80, dur_min)
            for k in range(n_samples):
                t = s + timedelta(minutes=k * (dur_min / max(1, n_samples)))
                ramp = min(1.0, (k + 1) / 8.0)
                val = int(round(avg_hr * (0.78 + 0.22 * ramp) + rnd.uniform(-4, 4)))
                record("HKQuantityTypeIdentifierHeartRate", "Apple Watch", "count/min", val, t)
            # HR recovery
            record("HKQuantityTypeIdentifierHeartRateRecoveryOneMinute", "Apple Watch", "count/min", rnd.randint(20, 32), e + timedelta(minutes=1))
            # route GPX
            rid = f"route_{d.isoformat()}_{s.strftime('%H.%M.%S')}"
            path = f"/workout-routes/{rid}.gpx"
            n_pts = 70
            base_lat, base_lon = 55.7558, 37.6173
            phase = rnd.uniform(0, math.pi * 2)
            pts = []
            for k in range(n_pts):
                frac = k / (n_pts - 1)
                lat = base_lat + 0.012 * math.sin(frac * math.pi * 2 + phase) * 0.5 + 0.008 * frac
                lon = base_lon + 0.02 * math.cos(frac * math.pi * 2 + phase) * 0.5 + 0.004 * frac
                ele = 140 + 14 * math.sin(frac * math.pi * 2) + 6 * frac
                t = s + timedelta(minutes=dur_min * frac)
                pts.append([lat, lon, ele, t - timedelta(hours=3)])  # GPX UTC
            def _hav(a, b, c, e_):
                r = 6371.0
                p1, p2 = math.radians(a), math.radians(c)
                dp = math.radians(c - a); dl = math.radians(e_ - b)
                h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
                return 2 * r * math.asin(min(1.0, math.sqrt(h)))
            raw_len = sum(_hav(pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1]) for k in range(len(pts) - 1))
            if raw_len > 0:
                f = dist / raw_len
                pts = [[base_lat + (p[0] - base_lat) * f, base_lon + (p[1] - base_lon) * f, p[2], p[3]] for p in pts]
            pts = [tuple(p) for p in pts]
            gpx_files[f"apple_health_export{path}"] = gpx_for(pts)
            route_attrs = attrs({'sourceName': 'Apple Watch', 'sourceVersion': '10.4', 'creationDate': fmt(e), 'startDate': fmt(s), 'endDate': fmt(e)})
            file_ref = attrs({'path': path})
            add(f'<WorkoutRoute {route_attrs}><MetadataEntry key="HKMetadataKeySyncIdentifier" value="route-{rid}"/><FileReference {file_ref}/></WorkoutRoute>')
            workout_route_keys.append(rid)

    # ---- records per day ----
    for i in range(days):
        d = start + timedelta(days=i)
        active = 0.0
        exercise = 0
        stood = 0

        # steps by hour
        steps_total = 0
        for h in range(7, 23):
            base = 220 + 520 * math.exp(-((h - 13) ** 2) / 20) + 260 * math.exp(-((h - 18) ** 2) / 5)
            if d.weekday() >= 5:
                base += 120
            v = int(max(20, base + rnd.randint(-90, 110)))
            start_dt = day_dt(d, h, rnd.randint(0, 35))
            end_dt = start_dt + timedelta(minutes=rnd.randint(8, 20))
            record("HKQuantityTypeIdentifierStepCount", "iPhone", "count", v, start_dt, end_dt)
            steps_total += v
        # duplicate steps records (idempotency test)
        if i % 10 == 0:
            for _ in range(2):
                t = day_dt(d, 12, 15)
                record("HKQuantityTypeIdentifierStepCount", "iPhone", "count", 321, t, t + timedelta(minutes=10))
        record("HKQuantityTypeIdentifierDistanceWalkingRunning", "iPhone", "km", f"{steps_total * 0.00072:.3f}", day_dt(d, 7, 0), day_dt(d, 22, 30))
        record("HKQuantityTypeIdentifierFlightsClimbed", "Apple Watch", "count", rnd.randint(4, 18), day_dt(d, 8, 0), day_dt(d, 21, 0))

        # energy, stand, exercise
        for h in range(24):
            basal = round(58 + rnd.uniform(-6, 8), 2)
            record("HKQuantityTypeIdentifierBasalEnergyBurned", "Apple Watch", "kcal", basal, day_dt(d, h, 0), day_dt(d, h, 59))
            if 7 <= h <= 22:
                act = round(12 + 55 * math.exp(-((h - 13) ** 2) / 22) + rnd.uniform(0, 28), 2)
                record("HKQuantityTypeIdentifierActiveEnergyBurned", "Apple Watch", "kcal", act, day_dt(d, h, 0), day_dt(d, h, 59))
                active += act
                if rnd.random() < 0.82:
                    record("HKCategoryTypeIdentifierAppleStandHour", "Apple Watch", "count", "HKCategoryValueAppleStandHourStood", day_dt(d, h, 1), day_dt(d, h, 2))
                    stood += 1
        ex_min = rnd.randint(22, 58)
        record("HKQuantityTypeIdentifierAppleExerciseTime", "Apple Watch", "min", ex_min, day_dt(d, 12, 0), day_dt(d, 12, ex_min))
        sum_active[d] = round(active, 1)
        sum_exercise[d] = min(120, ex_min)
        sum_stand[d] = stood

        # heart rate every 30 min
        for half in range(48):
            t = day_dt(d, 0, 0) + timedelta(minutes=half * 30 + rnd.randint(-3, 3))
            if any(ws <= t <= we for ws, we in workout_windows.get(d, [])):
                continue
            h = t.hour + t.minute / 60.0
            base = 56 + 16 * (0.5 + 0.5 * math.sin((h - 8) / 24 * math.pi * 2 + 0.4)) + (5 if h < 6 else 0) * 0.0 + (7 if h >= 22 else 0)
            v = int(round(base + rnd.uniform(-4, 4)))
            record("HKQuantityTypeIdentifierHeartRate", "Apple Watch", "count/min", max(46, v), t)

        # daily cardio metrics
        rhr = int(round(59 + 2.2 * math.sin(i / 9.0) + rnd.uniform(-1.5, 1.5)))
        record("HKQuantityTypeIdentifierRestingHeartRate", "Apple Watch", "count/min", rhr, day_dt(d, 6, 30))
        record("HKQuantityTypeIdentifierWalkingHeartRateAverage", "Apple Watch", "count/min", int(round(102 + rnd.uniform(-3, 3))), day_dt(d, 13, 0))
        for hh in (7, 22):
            record("HKQuantityTypeIdentifierHeartRateVariabilitySDNN", "Apple Watch", "ms", round(46 + 6 * math.sin(i / 6.0) + rnd.uniform(-5, 5), 1), day_dt(d, hh, 5))
        if i % 7 == 0:
            record("HKQuantityTypeIdentifierVO2Max", "Apple Watch", "mL/min·kg", round(45 + rnd.uniform(-1.6, 1.6), 1), day_dt(d, 18, 0))

        # body
        if i % 3 == 0:
            record("HKQuantityTypeIdentifierBodyMass", "Salus Scale", "kg", round(83.2 - i * 0.012 + rnd.uniform(-0.4, 0.4), 1), day_dt(d, 7, 15))
        if i == 0:
            record("HKQuantityTypeIdentifierHeight", "iPhone", "cm", 180, day_dt(d, 7, 0))
        if i % 7 == 1:
            record("HKQuantityTypeIdentifierBodyFatPercentage", "Salus Scale", "%", round(0.215 + rnd.uniform(-0.01, 0.01), 3), day_dt(d, 7, 16))
            record("HKQuantityTypeIdentifierLeanBodyMass", "Salus Scale", "kg", round(64.3 + rnd.uniform(-0.3, 0.3), 1), day_dt(d, 7, 16))
        if i % 14 == 0:
            record("HKQuantityTypeIdentifierWaistCircumference", "Salus Scale", "cm", round(88 + rnd.uniform(-1, 1), 1), day_dt(d, 7, 17))
        if i % 3 == 1:
            record("HKQuantityTypeIdentifierBodyTemperature", "Thermometer", "degC", round(36.6 + rnd.uniform(-0.15, 0.15), 1), day_dt(d, 8, 0))

        # mobility
        record("HKQuantityTypeIdentifierWalkingSpeed", "iPhone", "km/hr", round(4.9 + rnd.uniform(-0.3, 0.3), 2), day_dt(d, 13, 0))
        record("HKQuantityTypeIdentifierWalkingStepLength", "iPhone", "cm", round(74 + rnd.uniform(-3, 3), 1), day_dt(d, 13, 5))
        record("HKQuantityTypeIdentifierWalkingAsymmetryPercentage", "iPhone", "%", round(0.04 + rnd.uniform(-0.015, 0.015), 3), day_dt(d, 13, 10))
        record("HKQuantityTypeIdentifierWalkingDoubleSupportPercentage", "iPhone", "%", round(0.26 + rnd.uniform(-0.02, 0.02), 3), day_dt(d, 13, 15))
        record("HKQuantityTypeIdentifierAppleWalkingSteadiness", "iPhone", "%", round(0.91 + rnd.uniform(-0.03, 0.03), 3), day_dt(d, 13, 20))
        if i % 7 == 0:
            record("HKQuantityTypeIdentifierStairAscentSpeed", "Apple Watch", "m/s", round(0.55 + rnd.uniform(-0.05, 0.05), 2), day_dt(d, 15, 0))
            record("HKQuantityTypeIdentifierStairDescentSpeed", "Apple Watch", "m/s", round(0.48 + rnd.uniform(-0.05, 0.05), 2), day_dt(d, 15, 5))
        if i % 30 == 0:
            record("HKQuantityTypeIdentifierSixMinuteWalkTestDistance", "Apple Watch", "m", round(520 + rnd.uniform(-25, 25), 0), day_dt(d, 11, 0), day_dt(d, 11, 6))

        # environment
        for h in range(8, 22):
            m0 = rnd.randint(0, 35)
            t0 = day_dt(d, h, m0)
            record("HKQuantityTypeIdentifierEnvironmentalAudioExposure", "Apple Watch", "dBASPL", round(44 + rnd.uniform(-6, 14), 1), t0, t0 + timedelta(minutes=20))
        for _ in range(8):
            t = day_dt(d, rnd.randint(8, 20), rnd.randint(0, 59))
            record("HKQuantityTypeIdentifierHeadphoneAudioExposure", "iPhone", "dBASPL", round(74 + rnd.uniform(-6, 10), 1), t, t + timedelta(minutes=25))
        record("HKQuantityTypeIdentifierTimeInDaylight", "Apple Watch", "min", rnd.randint(35, 130), day_dt(d, 9, 0), day_dt(d, 19, 0))

        # optional / dietary
        if i % 3 == 0:
            record("HKCategoryTypeIdentifierMindfulSession", "Mindfulness", "min", "", day_dt(d, 8, 30), day_dt(d, 8, 45))
        for hh in (8, 11, 14, 18):
            record("HKQuantityTypeIdentifierDietaryWater", "Salus", "L", 0.25, day_dt(d, hh, 0))
        record("HKQuantityTypeIdentifierDietaryCaffeine", "Salus", "mg", rnd.randint(70, 170), day_dt(d, 8, 20))
        for hh, kcal in ((8, 480), (13, 650), (19, 700)):
            record("HKQuantityTypeIdentifierDietaryEnergyConsumed", "Salus", "kcal", kcal + rnd.randint(-60, 60), day_dt(d, hh, 15))
        if i % 7 == 2:
            record("HKQuantityTypeIdentifierBloodPressureSystolic", "Tonometer", "mmHg", rnd.randint(116, 126), day_dt(d, 8, 0))
            record("HKQuantityTypeIdentifierBloodPressureDiastolic", "Tonometer", "mmHg", rnd.randint(72, 80), day_dt(d, 8, 0))
            record("HKQuantityTypeIdentifierBloodGlucose", "Glucometer", "mg/dL", rnd.randint(88, 97), day_dt(d, 7, 30))

        # ---- sleep for the night ending on d (skip the first day) ----
        if i >= 1:
            wake = datetime(d.year, d.month, d.day, 6, 30) + timedelta(minutes=rnd.randint(-40, 40))
            bed = datetime(d.year, d.month, d.day, 0, 0) - timedelta(hours=1) + timedelta(minutes=rnd.randint(-35, 20))
            # iPhone coarse source
            record("HKCategoryTypeIdentifierSleepAnalysis", "iPhone", "count", "HKCategoryValueSleepAnalysisInBed", bed - timedelta(minutes=10), wake + timedelta(minutes=5))
            record("HKCategoryTypeIdentifierSleepAnalysis", "iPhone", "count", "HKCategoryValueSleepAnalysisAsleep", bed + timedelta(minutes=25), wake - timedelta(minutes=10))
            # Watch detailed
            record("HKCategoryTypeIdentifierSleepAnalysis", "Apple Watch", "count", "HKCategoryValueSleepAnalysisInBed", bed - timedelta(minutes=15), wake + timedelta(minutes=10))
            cursor = bed
            goal_sleep = min(rnd.randint(390, 470), int((wake - bed).total_seconds() // 60) - 15)
            elapsed = 0
            cycle = 0
            while elapsed < goal_sleep - 15 and cursor < wake - timedelta(minutes=10):
                seq = [("core", rnd.randint(20, 35)), ("deep", rnd.randint(15, 32) if cycle < 3 else 0),
                       ("core", rnd.randint(15, 25)), ("rem", rnd.randint(12, 28))]
                if cycle > 0 and rnd.random() < 0.35:
                    seq.insert(0, ("awake", rnd.randint(2, 7)))
                progressed = False
                for stage, mins in seq:
                    if mins <= 0:
                        continue
                    remaining = int((wake - cursor).total_seconds() // 60) - 3
                    if remaining < 4:
                        break
                    mins = min(mins, remaining)
                    end = cursor + timedelta(minutes=mins)
                    val = {"core": "HKCategoryValueSleepAnalysisAsleepCore", "deep": "HKCategoryValueSleepAnalysisAsleepDeep",
                           "rem": "HKCategoryValueSleepAnalysisAsleepREM", "awake": "HKCategoryValueSleepAnalysisAwake"}[stage]
                    record("HKCategoryTypeIdentifierSleepAnalysis", "Apple Watch", "count", val, cursor, end)
                    cursor = end
                    elapsed += mins
                    progressed = True
                cycle += 1
                if not progressed:
                    break
            # physiological signals in sleep
            t = bed + timedelta(minutes=40)
            while t < wake - timedelta(minutes=20):
                record("HKQuantityTypeIdentifierHeartRate", "Apple Watch", "count/min", int(round(54 + rnd.uniform(-4, 4))), t)
                t += timedelta(minutes=40)
            for k in range(3):
                record("HKQuantityTypeIdentifierRespiratoryRate", "Apple Watch", "count/min", round(14.4 + rnd.uniform(-0.9, 0.9), 1), bed + timedelta(minutes=90 + k * 110))
            for k in range(4):
                record("HKQuantityTypeIdentifierOxygenSaturation", "Apple Watch", "%", round(0.955 + rnd.uniform(0, 0.035), 3), bed + timedelta(minutes=70 + k * 85))
            record("HKQuantityTypeIdentifierAppleSleepingWristTemperature", "Apple Watch", "degC", round(35.95 + rnd.uniform(-0.18, 0.18), 2), wake - timedelta(minutes=30))

        add(f"<ActivitySummary {attrs({'dateComponents': d.isoformat(), 'activeEnergyBurned': f'{active:.2f}', 'activeEnergyBurnedGoal': '600', 'activeEnergyBurnedUnit': 'kcal', 'appleExerciseTime': str(ex_min), 'appleExerciseTimeGoal': '30', 'appleStandHours': str(stood), 'appleStandHoursGoal': '12'})}/>")

    # unknown + malformed-ish category records (skipped)
    record("HKCategoryTypeIdentifierStateOfMind", "iPhone", "count", "HKStateOfMindValence", day_dt(end, 20, 0))

    xml = ('<?xml version="1.0" encoding="UTF-8"?>\n'
           '<!DOCTYPE HealthData [<!ELEMENT HealthData (ExportDate,Me,(Record|Workout|WorkoutRoute|ActivitySummary)*)>]>\n'
           '<HealthData locale="ru_RU">'
           f'<ExportDate value="{fmt(datetime(end.year, end.month, end.day, 12, 0))}"/>'
           '<Me HKCharacteristicTypeIdentifierDateOfBirth="1990-01-01" HKCharacteristicTypeIdentifierBiologicalSex="HKBiologicalSexNotSet" HKCharacteristicTypeIdentifierBloodType="HKBloodTypeNotSet" HKCharacteristicTypeIdentifierFitzpatrickSkinType="HKFitzpatrickSkinTypeNotSet"/>'
           + "\n".join(lines) + '</HealthData>')

    with zipfile.ZipFile(out_path, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        z.writestr("apple_health_export/export.xml", xml)
        for name, content in gpx_files.items():
            z.writestr(name, content)
        z.writestr("apple_health_export/electrocardiograms/ecg_2025-11-01.csv", "timestamp,mV\n2025-11-01 10:00:00,0.12\n")
    return {"out": str(out_path), "records": len(lines), "ranges": f"{start}..{end}", "routes": len(gpx_files)}


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="/tmp/salus-export.zip")
    ap.add_argument("--days", type=int, default=75)
    ap.add_argument("--end", default=None)
    ap.add_argument("--seed", type=int, default=7)
    a = ap.parse_args()
    info = generate(a.out, a.days, date.fromisoformat(a.end) if a.end else None, a.seed)
    print(info)
