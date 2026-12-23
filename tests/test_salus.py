import io
import time
import zipfile
from datetime import date

from fastapi.testclient import TestClient

from app import config
from app.main import app
from gen_fixture import generate

client = TestClient(app)
STATE = {}


def _make_fixture(path, seed=7, days=42):
    generate(str(path), days=days, end_date=date.today(), seed=seed)
    return path


def _poll_import(import_id, timeout=60):
    deadline = time.time() + timeout
    last = None
    while time.time() < deadline:
        r = client.get(f"/api/imports/{import_id}")
        assert r.status_code == 200
        last = r.json()
        if last["status"] in ("succeeded", "failed", "interrupted"):
            return last
        time.sleep(0.2)
    raise AssertionError(f"import timeout: {last}")


def _upload(path):
    with open(path, "rb") as fh:
        return client.post("/api/imports", files={"file": (path.name, fh, "application/zip")})


def test_01_health_and_empty_state():
    r = client.get("/api/health")
    assert r.status_code == 200 and r.json()["status"] == "ok"
    assert r.headers.get("cache-control") == "no-store"
    assert client.get("/api/dataset").json() == {"dataset": None}
    assert client.get("/api/overview").json()["empty"] is True
    assert client.get("/api/workouts").json()["empty"] is True
    assert len(client.get("/api/catalog").json()["items"]) > 30


def test_02_validation_errors():
    r = client.post("/api/imports")
    assert r.status_code == 400 and r.json()["error"]["code"] == "file_required"
    r = client.post("/api/imports", files={"file": ("bad.zip", io.BytesIO(b"not a zip"), "application/zip")})
    assert r.status_code == 422 and r.json()["error"]["code"] == "not_health_export"
    r = client.get("/api/metrics/steps?from=2026-12-22&to=2026-01-01")
    assert r.status_code == 400 and r.json()["error"]["code"] == "invalid_range"
    r = client.get("/api/metrics/nope")
    assert r.status_code == 404 and r.json()["error"]["code"] == "unknown_type"
    r = client.post("/api/imports", files={"file": ("empty.zip", io.BytesIO(b""), "application/zip")})
    assert r.status_code == 400


def test_03_import_fixture(tmp_path):
    zip_path = _make_fixture(tmp_path / "salus-export.zip", seed=7)
    STATE["zip"] = zip_path
    r = _upload(zip_path)
    assert r.status_code == 202, r.text
    j = r.json()
    STATE["import1"] = j["importId"]
    STATE["sha"] = None
    assert j["status"] == "queued"
    res = _poll_import(j["importId"])
    assert res["status"] == "succeeded", res
    c = res["counts"]
    assert c["recordsTotal"] > 5000
    assert c["workouts"] > 5
    assert c["routes"] > 5
    assert c["sleepNights"] >= 35
    assert c["activitySummaries"] >= 40
    assert c["duplicates"] > 0
    assert c["skipped"] >= 1
    assert res["period"]["from"] and res["period"]["to"]
    assert "ecg_not_supported" in res["warnings"]
    STATE["dataset1"] = res


def test_04_duplicate_upload_returns_existing(tmp_path):
    r = _upload(STATE["zip"])
    assert r.status_code == 200, r.text
    j = r.json()
    assert j["duplicate"] is True and j["importId"] == STATE["import1"]


def test_05_dataset_and_active(tmp_path):
    ds = client.get("/api/dataset").json()["dataset"]
    assert ds["importId"] == STATE["import1"]
    assert ds["records"] > 5000
    assert ds["workouts"] > 5
    assert ds["sleepNights"] >= 35


def test_06_api_smoke_all_sections():
    endpoints = ["catalog", "overview", "summary", "cardio", "sleep", "activity", "workouts", "recovery",
                 "respiratory", "body", "mobility", "environment", "trends", "correlations", "timeline", "report", "types", "datasets"]
    for ep in endpoints:
        r = client.get(f"/api/{ep}")
        assert r.status_code == 200, (ep, r.text[:300])
        assert r.json() is not None
    ov = client.get("/api/overview").json()
    assert len(ov["cards"]) >= 5
    assert len(ov["atlas"]) == 6
    assert ov["recovery"]["version"] == "1.0"
    assert len(ov["insights"]) >= 1


def test_07_metrics_aggregation():
    to = date.today().isoformat()
    r = client.get(f"/api/metrics/steps?from={to}&to={to}")
    m = r.json()
    assert m["series"][0]["value"] > 0
    # heart rate is dense daily and has min/max
    m = client.get("/api/metrics/heartRate?interval=day").json()
    assert all("min" in p and "max" in p for p in m["series"])
    assert any(p["value"] is not None for p in m["series"])
    # invalid agg / interval
    assert client.get("/api/metrics/steps?agg=bogus").status_code == 400
    assert client.get("/api/metrics/steps?interval=century").status_code == 400
    # baseline block
    m = client.get("/api/metrics/hrv?interval=day&baseline=true").json()
    assert "baseline" in m
    # weight last
    m = client.get("/api/metrics/bodyMass?interval=day&agg=last").json()
    assert [p for p in m["series"] if p["value"] is not None]


def test_08_sleep_and_night():
    sl = client.get("/api/sleep").json()
    assert sl["nights"] and sl["totals"]["avgTotalAsleepMin"] > 240
    last = sl["nights"][-1]
    assert last["primarySource"] in ("Apple Watch", "iPhone")
    night = client.get(f"/api/sleep/night?date={last['date']}").json()
    assert night["primarySource"] == "Apple Watch"
    assert night["totalAsleepMin"] > 240
    assert night["deepMin"] > 0 and night["remMin"] > 0 and night["coreMin"] > 0
    assert len(night["stages"]) >= 5
    assert len(night["heartRate"]) >= 5
    assert len(night["oxygen"]) >= 1
    assert client.get("/api/sleep/night?date=1990-01-01").status_code == 404


def test_09_workout_detail():
    wl = client.get("/api/workouts?from=2020-01-01&to=2099-01-01").json()
    assert wl["workouts"]
    with_route = [w for w in wl["workouts"] if w["routeAvailable"]]
    assert with_route
    w = client.get(f"/api/workouts/{with_route[0]['id']}").json()
    assert w["durationMin"] > 10
    assert w["routeAvailable"] is True
    assert len(w["route"]) > 10
    assert len(w["elevation"]) > 5
    assert w["elevationGainM"] is not None
    assert len(w["heartRateSeries"]) > 5
    assert client.get("/api/workouts/nope").status_code == 404


def test_10_settings_and_zones():
    r = client.put("/api/settings", json={"hrMax": 190, "sleepTargetMin": 450})
    assert r.status_code == 200 and r.json()["hrMax"] == 190
    c = client.get("/api/cardio").json()
    assert c["zonesConfigured"] is True
    assert len(c["zones"]) == 5
    assert abs(sum(z["pct"] for z in c["zones"]) - 100) < 1.5
    rec = client.get("/api/recovery").json()
    assert rec["available"] is True
    assert 0 <= rec["score"] <= 100
    assert len(rec["components"]) == 5
    assert "clamp(" in rec["formula"]
    assert client.put("/api/settings", json={"hrMax": 10}).status_code == 400
    assert client.put("/api/settings", json={"sleepTargetMin": 10}).status_code == 400


def test_11_records_cursor_and_export():
    r = client.get("/api/records?type=steps&limit=2").json()
    assert len(r["items"]) == 2 and r["nextCursor"]
    r2 = client.get(f"/api/records?type=steps&limit=2&cursor={r['nextCursor']}").json()
    assert r2["items"][0]["id"] != r["items"][0]["id"]
    assert client.get("/api/records").status_code == 400
    csv = client.get("/api/export.csv?type=steps")
    assert csv.status_code == 200 and "bucket,value" in csv.text and "Шаги" in csv.text


def test_12_correlations_and_report():
    corr = client.get("/api/correlations").json()
    assert len(corr["pairs"]) >= 4
    avail = [p for p in corr["pairs"] if p["available"]]
    assert avail and avail[0]["n"] >= 14
    assert -1 <= avail[0]["r"] <= 1
    assert "причинно-следственную" in avail[0]["caveat"]
    rep = client.get("/api/report").json()
    assert rep["overview"]["cards"]
    assert rep["disclaimer"]


def test_13_invalid_xml_keeps_active(tmp_path):
    bad = tmp_path / "broken.zip"
    with zipfile.ZipFile(bad, "w") as z:
        z.writestr("apple_health_export/export.xml", '<?xml version="1.0"?><HealthData><Record type="HKQuantityTypeIdentifierStepCount" value="1" startDate="2026-01-01 10:00:00 +0300" endDate="2026-01-01 10:00:00 +0300"><broken>')
    r = _upload(bad)
    assert r.status_code == 202
    res = _poll_import(r.json()["importId"])
    assert res["status"] == "failed"
    assert res["error"]["code"] == "invalid_xml"
    ds = client.get("/api/dataset").json()["dataset"]
    assert ds["importId"] == STATE["import1"]
    assert sum(1 for _ in config.DATASETS_DIR.glob("*.duckdb")) == 1


def test_14_generations_and_activate(tmp_path):
    zip2 = _make_fixture(tmp_path / "salus-export-2.zip", seed=99, days=40)
    r = _upload(zip2)
    assert r.status_code == 202
    res = _poll_import(r.json()["importId"])
    assert res["status"] == "succeeded"
    ds = client.get("/api/datasets").json()
    assert ds["active"] == res["id"]
    assert ds["previous"] == STATE["import1"]
    assert len(ds["datasets"]) == 2
    # rollback to previous generation
    r = client.post(f"/api/datasets/{STATE['import1']}/activate")
    assert r.status_code == 200
    ds2 = client.get("/api/datasets").json()
    assert ds2["active"] == STATE["import1"]
    assert ds2["previous"] == res["id"]
    # only current + previous kept on disk
    files = list(config.DATASETS_DIR.glob("*.duckdb"))
    assert len(files) <= 2


def test_15_cleanup_and_state():
    # uploaded archives and temp XML are removed after import
    leftovers = [p for p in config.DATA_DIR.rglob("*") if p.suffix in (".zip", ".upload") or p.name.endswith(".xml")]
    assert leftovers == []
    assert not list(config.TMP_DIR.glob("*.xml"))
    state = client.get("/api/datasets").json()
    assert state["active"]
    # import with error doesn't crash service
    assert client.get("/api/health").status_code == 200


# ---------------- SALUS v2.0 physiological state engine ----------------
def test_16_system_payload_structure():
    from datetime import date as ddate
    r = client.get("/api/system")
    assert r.status_code == 200, r.text[:400]
    s = r.json()
    for key in ["state", "domains", "hypotheses", "analogs", "seismograph", "changepoints", "lagMatrix",
                "constellation", "phaseSpace", "river", "sections", "circadian", "quality", "fingerprint", "report", "recovery"]:
        assert key in s, key
    assert s["engineVersion"] == "2.0"
    assert s["recovery"]["experimental"] is True
    assert len(s["domains"]) == 7
    for d in s["domains"]:
        assert {"key", "title", "value", "direction", "directionText", "durationDays", "baseline", "components",
                "availability", "level1", "method"} <= set(d.keys())
    ids = [h["id"] for h in s["hypotheses"]["items"]]
    assert ids == list("ABCDEFG")
    for h in s["hypotheses"]["items"]:
        assert h["level"] in ("insufficient", "preliminary", "sustained", "repeated", "none")
        assert h["levelLabel"]
        assert isinstance(h["support"], list) and isinstance(h["contradict"], list)
        assert isinstance(h["neutral"], list) and isinstance(h["missing"], list)
        assert h["verdict"] and h["method"] and h["limitations"] and h["alternatives"]
        assert h["analysisWindow"]["days"] == 7
    aw = s["analysisWindow"]
    bw = s["baselineWindow"]
    assert aw["days"] == 7
    assert (ddate.fromisoformat(aw["from"]) - ddate.fromisoformat(bw["to"])).days == 1
    assert bw["days"] == 28
    assert len(s["fingerprint"]["axes"]) >= 6
    assert s["state"]["text"] and s["state"]["headline"]


def test_17_engine_sections_and_quality():
    s = client.get("/api/system").json()
    sec = s["sections"]
    assert set(["cardio", "sleep", "activity", "recovery"]) <= set(sec.keys())
    for k in sec:
        assert len(sec[k]["items"]) >= 6
        assert sec[k]["method"]
        for it in sec[k]["items"]:
            assert "key" in it and "label" in it and "available" in it
    labels = {it["key"] for it in sec["sleep"]["items"]}
    assert {"sleep_regularity", "social_jetlag", "sleep_fragmentation", "sleep_variability"} <= labels
    rec_keys = {it["key"] for it in sec["recovery"]["items"]}
    assert {"recovery_momentum", "recovery_persistence", "activity_load", "cumulative_load"} <= rec_keys
    act = sec["activity"]
    assert sum(act["movementDistribution"].values() or [0]) > 0 or act["missingDays"] >= 0
    ql = s["quality"]
    keys = {it["key"] for it in ql["items"]}
    assert {"hrv", "steps", "sleep", "workouts"} <= keys
    steps = next(it for it in ql["items"] if it["key"] == "steps")
    assert steps["count"] > 0 and steps["daysWithData"] > 0 and steps["sources"]
    assert any("не является показателем" in n for n in ql["notes"])


def test_18_engine_compositions():
    s = client.get("/api/system").json()
    se = s["seismograph"]
    assert len(se["tracks"]) == 6
    assert len(se["days"]) == s["period"]["days"]
    for t in se["tracks"]:
        assert len(t["values"]) == len(se["days"])
    lm = s["lagMatrix"]
    assert len(lm["metrics"]) == 6
    assert len(lm["cells"]) == 30
    for c in lm["cells"]:
        assert 0 <= c["lag"] <= 3 or not c["available"]
    con = s["constellation"]
    assert len(con["nodes"]) == 8 and len(con["edges"]) >= 1
    for e in con["edges"]:
        assert abs(e["r"]) >= 0.2 and e["n"] >= 14 and len(e["points"]) > 0
    ps = s["phaseSpace"]
    assert isinstance(ps["points"], list)
    for p in ps["points"]:
        assert "x" in p and "y" in p and "bucket" in p
    cp = s["changepoints"]
    assert "method" in cp and isinstance(cp["items"], list)
    for c in cp["items"]:
        assert c["effect"] >= 0.9 and c["nBefore"] >= 5 and c["nAfter"] >= 5
    an = s["analogs"]
    assert "caveat" in an and "не является прогнозом" in an["caveat"]
    for item in an["items"]:
        assert 0 <= item["similarity"] <= 1 and item["durationDays"] >= 1
    river = s["river"]
    assert len(river["days"]) == s["period"]["days"]


def test_19_report_v2():
    r = client.get("/api/report")
    assert r.status_code == 200
    d = r.json()
    sysr = d.get("system", {}).get("report")
    assert sysr is not None
    for key in ["mainObservation", "changes", "simultaneous", "explanations", "contradictions",
                "historicalContext", "watchlist", "limitations", "analysisWindow"]:
        assert key in sysr, key
    assert sysr["mainObservation"]["title"] and sysr["mainObservation"]["text"]
    assert isinstance(sysr["limitations"], list) and sysr["limitations"]


def test_20_engine_future_period_graceful():
    r = client.get("/api/system?from=2090-01-01&to=2090-01-10")
    assert r.status_code == 200, r.text[:300]
    s = r.json()
    assert s["state"]["direction"] == "insufficient"
    assert all(h["level"] in ("insufficient", "none") for h in s["hypotheses"]["items"])
    assert s["analogs"]["available"] is False
    r = client.get("/api/data-quality?from=2090-01-01&to=2090-01-10")
    assert r.status_code == 200 and r.json()["items"] == []


def test_21_day_endpoint():
    today = date.today().isoformat()
    r = client.get(f"/api/day?date={today}")
    assert r.status_code == 200
    d = r.json()
    assert d["date"] == today and len(d["metrics"]) >= 9
    for m in d["metrics"]:
        assert {"key", "label", "value", "z", "available"} <= set(m.keys())
    assert client.get("/api/day").status_code == 400
    assert client.get("/api/day?date=not-a-date").status_code == 400
    old = client.get("/api/day?date=1990-01-01")
    assert old.status_code == 200 and all(m["value"] is None for m in old.json()["metrics"])


def test_22_hypotheses_and_quality_endpoints():
    h = client.get("/api/hypotheses").json()
    assert len(h["items"]) == 7
    ql = client.get("/api/data-quality").json()
    assert ql["totalDays"] >= 1 and ql["items"]
    cp = client.get("/api/change-points").json()
    assert "items" in cp and "method" in cp


def test_23_datasets_availability_flag():
    ds = client.get("/api/datasets").json()
    assert ds["datasets"]
    for d in ds["datasets"]:
        assert isinstance(d["available"], bool)
    active = next(d for d in ds["datasets"] if d["active"])
    assert active["available"] is True
