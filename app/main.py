import asyncio
import csv
import io
import json
import shutil
import threading
import uuid
from datetime import date, datetime, timedelta, time as dtime
from pathlib import Path

import duckdb
from fastapi import FastAPI, File, Request, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles

from . import analytics, catalog, config, engine, importer, store
from .analytics import ApiError
from .timeutil import iso_local

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"

app = FastAPI(title="SALUS", version=config.APP_VERSION, docs_url="/api/docs", openapi_url="/api/openapi.json")

store.ensure_dirs()
store.reset_stale_imports()


def _migrate_active_dataset():
    """One-time migration of derived sleep tables (episode-aware builder v2).

    Raw records are untouched; sleep_nights / sleep_stages are recomputed from
    them so existing installations get the corrected efficiency, midpoint and
    episode merging without a re-import.
    """
    active = store.get_active()
    if not active:
        return
    path = store.dataset_path(active)
    if not path.exists():
        return
    try:
        con = duckdb.connect(str(path))
        try:
            con.execute("CREATE TABLE IF NOT EXISTS _meta (key VARCHAR PRIMARY KEY, value VARCHAR)")
            row = con.execute("SELECT value FROM _meta WHERE key = 'sleep_builder'").fetchone()
            if not row or row[0] != "2":
                importer.rebuild_sleep_nights_from_records(con)
                con.execute("INSERT OR REPLACE INTO _meta VALUES ('sleep_builder', '2')")
        finally:
            con.close()
    except Exception:
        # Migration must never prevent the service from starting.
        pass


_migrate_active_dataset()

_JOBS = {}


@app.exception_handler(ApiError)
async def api_error_handler(request: Request, exc: ApiError):
    return JSONResponse(status_code=exc.status, content={"error": {"code": exc.code, "message": exc.message, **({"details": exc.details} if exc.details else {})}})


@app.exception_handler(Exception)
async def generic_error_handler(request: Request, exc: Exception):
    return JSONResponse(status_code=500, content={"error": {"code": "internal_error", "message": str(exc)}})


@app.middleware("http")
async def no_store_middleware(request: Request, call_next):
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    elif request.url.path.startswith("/static/"):
        # Interface files change with each deployment; always revalidate.
        response.headers["Cache-Control"] = "no-cache"
    return response


def _period(request: Request, default_days=30):
    q = request.query_params
    return analytics.resolve_period(q.get("from"), q.get("to"), default_days)


def _settings():
    return store.read_settings()


# ---------- health / dataset / catalog ----------

@app.get("/api/health")
def health():
    return {"status": "ok", "version": config.APP_VERSION, "time": store.now_iso()}


@app.get("/api/dataset")
def dataset():
    with analytics.open_con() as con:
        info = analytics.dataset_info(con)
        if info is None:
            return {"dataset": None}
        return {"dataset": info}


@app.get("/api/catalog")
def get_catalog():
    with analytics.open_con() as con:
        avail = analytics.availability(con)
        return {"items": analytics.catalog_payload(avail), "dataset": analytics.dataset_info(con),
                "settings": _settings(), "systems": catalog.SYSTEM_RU}


@app.get("/api/types")
def types_alias(request: Request):
    with analytics.open_con() as con:
        avail = analytics.availability(con)
        items = []
        for m in catalog._CATALOG:
            a = avail.get(m.slug) or {}
            if a.get("count"):
                items.append({"type": m.slug, "title": m.title_ru, "unit": m.unit, "category": m.agg,
                              "count": a["count"], "from": a["from"], "to": a["to"]})
        return items


# ---------- metrics ----------

@app.get("/api/metrics/{type_}")
def metric(type_, request: Request):
    from_d, to_d = _period(request)
    interval = request.query_params.get("interval", "day")
    agg = request.query_params.get("agg", "auto")
    baseline = request.query_params.get("baseline", "false").lower() in ("1", "true", "yes")
    slug = analytics.type_meta(type_)
    m = catalog.BY_SLUG.get(slug) or catalog.BY_HK.get(type_)
    if m is None and slug != "bmi":
        raise ApiError(404, "unknown_type", f"Неизвестный тип: {type_}")
    with analytics.open_con() as con:
        if con is None:
            return {"slug": slug, "series": [], "totals": None, "dataset": None}
        return analytics.get_metric(con, slug, from_d, to_d, interval, agg, include_baseline=baseline)


@app.get("/api/summary")
def summary(request: Request):
    from_d, to_d = _period(request)
    settings = _settings()
    with analytics.open_con() as con:
        if con is None:
            return {"period": {"from": from_d.isoformat(), "to": to_d.isoformat()}, "previousPeriod": None, "cards": []}
        ov = analytics.overview(con, from_d, to_d, settings)
        cards = []
        for c in ov["cards"]:
            unit = c["unit"]
            val = c["value"]
            if unit == "min" and val is not None:
                unit = "min"
            cards.append({
                "id": c["slug"], "value": val, "unit": unit, "deltaPct": c["deltaPct"],
                "daysWithData": c["daysWithData"], "totalDays": c["totalDays"], "title": c["title"],
            })
        rec = ov["recovery"]
        cards.append({"id": "recovery", "title": "Recovery Index (SALUS)", "value": rec.get("score"),
                      "unit": "/100", "deltaPct": rec.get("trend"), "available": rec.get("available"),
                      "daysWithData": len(rec.get("history", [])), "totalDays": (to_d - from_d).days + 1})
        return {"period": {"from": from_d.isoformat(), "to": to_d.isoformat()},
                "previousPeriod": {"from": (from_d - timedelta(days=(to_d - from_d).days + 1)).isoformat(),
                                   "to": (from_d - timedelta(days=1)).isoformat()},
                "cards": cards}


@app.get("/api/overview")
def overview(request: Request):
    from_d, to_d = _period(request, 30)
    settings = _settings()
    with analytics.open_con() as con:
        if con is None:
            return {"empty": True, "from": from_d.isoformat(), "to": to_d.isoformat()}
        return analytics.overview(con, from_d, to_d, settings)


@app.get("/api/cardio")
def cardio(request: Request):
    from_d, to_d = _period(request, 30)
    with analytics.open_con() as con:
        if con is None:
            return {"empty": True}
        return analytics.cardio(con, from_d, to_d, _settings())


@app.get("/api/sleep")
def sleep(request: Request):
    from_d, to_d = _period(request, 30)
    with analytics.open_con() as con:
        if con is None:
            return {"nights": [], "totals": None, "empty": True}
        return analytics.sleep_section(con, from_d, to_d, _settings())


@app.get("/api/sleep/night")
def sleep_night(request: Request):
    d = request.query_params.get("date")
    if not d:
        raise ApiError(400, "missing_date", "Нужен параметр date")
    with analytics.open_con() as con:
        if con is None:
            raise ApiError(404, "unknown_sleep_night", "Нет активного набора")
        return analytics.sleep_night(con, d, _settings())


@app.get("/api/activity")
def activity(request: Request):
    from_d, to_d = _period(request, 30)
    with analytics.open_con() as con:
        if con is None:
            return {"empty": True, "days": []}
        return analytics.activity_section(con, from_d, to_d)


@app.get("/api/workouts")
def workouts(request: Request):
    from_d, to_d = _period(request, 90)
    wtype = request.query_params.get("type") or None
    with analytics.open_con() as con:
        if con is None:
            return {"workouts": [], "types": [], "empty": True}
        return analytics.workouts_list(con, from_d, to_d, wtype)


@app.get("/api/workouts/{wid}")
def workout_detail(wid: str):
    with analytics.open_con() as con:
        if con is None:
            raise ApiError(404, "unknown_workout", "Нет активного набора")
        return analytics.workout_detail(con, wid, _settings())


@app.get("/api/recovery")
def recovery(request: Request):
    from_d, to_d = _period(request, 30)
    with analytics.open_con() as con:
        if con is None:
            return {"available": False, "reason": "Нет данных", "components": [], "history": []}
        return analytics.compute_recovery(con, to_d, _settings())


@app.get("/api/respiratory")
def respiratory(request: Request):
    from_d, to_d = _period(request, 90)
    with analytics.open_con() as con:
        if con is None:
            return {"empty": True, "metrics": {}}
        return analytics.respiratory_section(con, from_d, to_d, _settings())


@app.get("/api/body")
def body(request: Request):
    from_d, to_d = _period(request, 180)
    with analytics.open_con() as con:
        if con is None:
            return {"empty": True, "metrics": {}}
        return analytics.body_section(con, from_d, to_d, _settings())


@app.get("/api/mobility")
def mobility(request: Request):
    from_d, to_d = _period(request, 90)
    with analytics.open_con() as con:
        if con is None:
            return {"empty": True, "metrics": {}}
        return analytics.mobility_section(con, from_d, to_d, _settings())


@app.get("/api/environment")
def environment(request: Request):
    from_d, to_d = _period(request, 30)
    with analytics.open_con() as con:
        if con is None:
            return {"empty": True, "metrics": {}}
        return analytics.environment_section(con, from_d, to_d, _settings())


@app.get("/api/trends")
def trends(request: Request):
    from_d, to_d = _period(request, 90)
    with analytics.open_con() as con:
        if con is None:
            return {"empty": True, "metrics": {}}
        return analytics.trends_section(con, from_d, to_d, _settings())


@app.get("/api/correlations")
def correlations(request: Request):
    from_d, to_d = _period(request, 90)
    with analytics.open_con() as con:
        if con is None:
            return {"pairs": [], "empty": True}
        return analytics.correlations_section(con, from_d, to_d, _settings())


@app.get("/api/timeline")
def timeline(request: Request):
    from_d, to_d = _period(request, 30)
    with analytics.open_con() as con:
        if con is None:
            return {"events": [], "empty": True}
        return analytics.timeline_section(con, from_d, to_d)


@app.get("/api/report")
def report(request: Request):
    from_d, to_d = _period(request, 7)
    with analytics.open_con() as con:
        if con is None:
            return {"empty": True}
        data = analytics.report_section(con, from_d, to_d, _settings())
        try:
            sysdata = engine.system_payload(con, from_d, to_d, _settings())
            data["system"] = {"report": sysdata.get("report"), "engineVersion": sysdata.get("engineVersion"),
                              "analysisWindow": sysdata.get("analysisWindow"), "hypotheses": sysdata.get("hypotheses")}
        except Exception as exc:
            data["system"] = {"report": None, "error": str(exc)}
        return data


@app.get("/api/records")
def records(request: Request):
    from_d, to_d = _period(request, 90)
    q = request.query_params
    limit = int(q.get("limit", "100"))
    with analytics.open_con() as con:
        if con is None:
            return {"items": [], "nextCursor": None, "empty": True}
        return analytics.records_page(con, q.get("type"), from_d, to_d, limit, q.get("cursor"))


@app.get("/api/export.csv")
def export_csv(request: Request):
    from_d, to_d = _period(request, 30)
    q = request.query_params
    slug = analytics.type_meta(q.get("type") or "steps")
    interval = q.get("interval", "day")
    with analytics.open_con() as con:
        if con is None:
            raise ApiError(404, "no_dataset", "Нет активного набора")
        res = analytics.get_metric(con, slug, from_d, to_d, interval, q.get("agg") or "auto")
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["bucket", "value", "min", "max", "count", "unit", "title"])
    for p in res["series"]:
        w.writerow([p["bucket"], p["value"], p["min"], p["max"], p["count"], res["unit"], res["title"]])
    data = buf.getvalue().encode("utf-8")
    filename = f"salus-{slug}-{from_d.isoformat()}-{to_d.isoformat()}.csv"
    return StreamingResponse(io.BytesIO(data), media_type="text/csv; charset=utf-8",
                             headers={"Content-Disposition": f'attachment; filename="{filename}"'})


# ---------- physiological state engine v2 ----------

@app.get("/api/system")
def system(request: Request):
    from_d, to_d = _period(request, 30)
    with analytics.open_con() as con:
        if con is None:
            return {"empty": True, "period": {"from": from_d.isoformat(), "to": to_d.isoformat()}, "state": {"headline": "Нет данных", "text": "Загрузите экспорт Apple Health", "direction": "insufficient"},
                    "domains": [], "hypotheses": {"items": [], "main": None, "triggered": []}, "analogs": {"items": [], "available": False},
                    "seismograph": {"days": [], "tracks": [], "episodes": []}, "changepoints": {"items": []}, "lagMatrix": {"metrics": [], "cells": []},
                    "constellation": {"nodes": [], "edges": []}, "phaseSpace": {"points": []}, "river": {"days": []}, "sections": {},
                    "circadian": {}, "quality": {"items": [], "notes": []}, "recovery": {"available": False}, "limitations": []}
        return engine.system_payload(con, from_d, to_d, _settings())


@app.get("/api/hypotheses")
def hypotheses(request: Request):
    from_d, to_d = _period(request, 30)
    with analytics.open_con() as con:
        if con is None:
            return {"items": [], "main": None, "triggered": []}
        sysdata = engine.system_payload(con, from_d, to_d, _settings())
        return sysdata["hypotheses"]


@app.get("/api/data-quality")
def data_quality(request: Request):
    from_d, to_d = _period(request, 30)
    with analytics.open_con() as con:
        if con is None:
            return {"items": [], "notes": [], "totalDays": (to_d - from_d).days + 1}
        return engine.data_quality(con, from_d, to_d)


@app.get("/api/day")
def day_detail(request: Request):
    d = request.query_params.get("date")
    if not d:
        raise ApiError(400, "missing_date", "Нужен параметр date")
    try:
        day_d = date.fromisoformat(d)
    except ValueError:
        raise ApiError(400, "invalid_date", "Некорректная дата")
    with analytics.open_con() as con:
        if con is None:
            raise ApiError(404, "unknown_day", "Нет активного набора")
        data = engine.day_detail(con, day_d, _settings())
        data["from"] = request.query_params.get("from")
        data["to"] = request.query_params.get("to")
        return data


@app.get("/api/barcode")
def barcode(request: Request):
    to_s = request.query_params.get("to")
    to_d = date.fromisoformat(to_s) if to_s else datetime.now(config.TZ).date()
    try:
        days = max(30, min(730, int(request.query_params.get("days", "180"))))
    except ValueError:
        days = 180
    with analytics.open_con() as con:
        if con is None:
            return {"days": [], "tracks": [], "empty": True}
        return engine.barcode_payload(con, to_d, days)


@app.get("/api/change-points")
def change_points(request: Request):
    from_d, to_d = _period(request, 30)
    with analytics.open_con() as con:
        if con is None:
            return {"items": []}
        sysdata = engine.system_payload(con, from_d, to_d, _settings())
        return sysdata["changepoints"]


# ---------- settings ----------

@app.get("/api/settings")
def get_settings():
    s = _settings()
    return {"hrMax": s.get("hrMax"), "sleepTargetMin": s.get("sleepTargetMin", 480),
            "theme": s.get("theme", "dark"), "tz": config.TZ_NAME, "version": config.APP_VERSION}


@app.put("/api/settings")
async def put_settings(request: Request):
    body = await request.json()
    patch = {}
    if "hrMax" in body:
        v = body["hrMax"]
        if v in (None, ""):
            patch["hrMax"] = None
        else:
            try:
                fv = float(v)
                if not (80 <= fv <= 230):
                    raise ApiError(400, "invalid_hr_max", "HR max должен быть от 80 до 230")
                patch["hrMax"] = fv
            except (TypeError, ValueError):
                raise ApiError(400, "invalid_hr_max", "HR max должен быть числом")
    if "sleepTargetMin" in body:
        try:
            fv = float(body["sleepTargetMin"])
            if not (300 <= fv <= 720):
                raise ApiError(400, "invalid_sleep_target", "Цель сна должна быть от 300 до 720 минут")
            patch["sleepTargetMin"] = fv
        except (TypeError, ValueError):
            raise ApiError(400, "invalid_sleep_target", "Цель сна должна быть числом")
    if "theme" in body and body["theme"] in ("dark", "light"):
        patch["theme"] = body["theme"]
    s = store.write_settings(patch)
    return {"hrMax": s.get("hrMax"), "sleepTargetMin": s.get("sleepTargetMin", 480),
            "theme": s.get("theme", "dark"), "tz": config.TZ_NAME, "version": config.APP_VERSION}


# ---------- imports ----------

@app.post("/api/imports")
async def create_import(file: UploadFile = File(None)):
    if file is None or not file.filename:
        raise ApiError(400, "file_required", "Нужно передать файл export.zip в поле file")
    import_id = "imp_" + uuid.uuid4().hex[:12]
    upload_path = config.TMP_DIR / f"{import_id}.upload"
    max_bytes = config.MAX_UPLOAD_MB * 1024 * 1024 if config.MAX_UPLOAD_MB > 0 else None
    size = 0
    h = __import__("hashlib").sha256()
    try:
        with open(upload_path, "wb") as out:
            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break
                size += len(chunk)
                if max_bytes is not None and size > max_bytes:
                    raise ApiError(413, "too_large", f"Файл больше лимита {config.MAX_UPLOAD_MB} МБ")
                h.update(chunk)
                out.write(chunk)
    except ApiError:
        upload_path.unlink(missing_ok=True)
        raise
    finally:
        await file.close()

    if size == 0:
        upload_path.unlink(missing_ok=True)
        raise ApiError(400, "file_required", "Файл пустой")

    sha = h.hexdigest()
    for item in store.read_state().get("imports", []):
        if item.get("sha256") == sha and item.get("status") == "succeeded":
            upload_path.unlink(missing_ok=True)
            return JSONResponse(status_code=200, content={"importId": item["id"], "status": "succeeded", "duplicate": True})

    try:
        kind_info = importer.validate_upload(upload_path)
    except importer.ImportError_ as exc:
        upload_path.unlink(missing_ok=True)
        raise ApiError(422, exc.code, exc.message, exc.details)

    entry = {
        "id": import_id, "status": "queued", "createdAt": store.now_iso(), "startedAt": None, "finishedAt": None,
        "sourceFile": file.filename, "sha256": sha, "bytes": size,
        "counts": {"recordsTotal": 0, "workouts": 0, "activitySummaries": 0, "routes": 0, "skipped": 0, "duplicates": 0},
        "period": None, "warnings": [], "error": None, "progress": {"phase": "queued", "records": 0},
    }
    store.add_import(entry)

    t = threading.Thread(target=importer.run_import, args=(import_id, upload_path, kind_info, entry), daemon=True)
    _JOBS[import_id] = t
    t.start()
    return JSONResponse(status_code=202, content={"importId": import_id, "status": "queued"})


@app.get("/api/imports")
def list_imports(request: Request):
    try:
        limit = max(1, min(50, int(request.query_params.get("limit", "50"))))
    except ValueError:
        limit = 50
    state = store.read_state()
    return {"imports": state.get("imports", [])[:limit], "active": state.get("active"), "previous": state.get("previous")}


@app.get("/api/imports/{import_id}")
def get_import(import_id: str):
    item = store.get_import(import_id)
    if not item:
        raise ApiError(404, "unknown_import", "Импорт не найден")
    return item


@app.get("/api/datasets")
def datasets():
    state = store.read_state()
    items = []
    for item in state.get("imports", []):
        if item.get("status") == "succeeded":
            items.append({
                "id": item["id"], "active": item["id"] == state.get("active"),
                "previous": item["id"] == state.get("previous"),
                "available": store.dataset_path(item["id"]).exists(),
                "createdAt": item.get("createdAt"), "finishedAt": item.get("finishedAt"),
                "period": item.get("period"), "counts": item.get("counts"),
            })
    return {"datasets": items, "active": state.get("active"), "previous": state.get("previous")}


@app.post("/api/datasets/{import_id}/activate")
def activate_dataset(import_id: str):
    item = store.get_import(import_id)
    if not item or item.get("status") != "succeeded" or not store.dataset_path(import_id).exists():
        raise ApiError(404, "unknown_dataset", "Набор не найден")
    store.activate(import_id)
    _migrate_active_dataset()
    return {"ok": True, "active": import_id}


# ---------- gallery demo endpoint (explicitly synthetic) ----------

@app.get("/api/gallery")
def gallery():
    return {"synthetic": True}


# ---------- static / SPA ----------

app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


@app.get("/", include_in_schema=False)
def root():
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/gallery", include_in_schema=False)
def gallery_page():
    return FileResponse(STATIC_DIR / "gallery.html")


@app.get("/{full_path:path}", include_in_schema=False)
def spa_fallback(full_path: str):
    if full_path.startswith("api/"):
        raise ApiError(404, "not_found", "Метод не найден")
    return FileResponse(STATIC_DIR / "index.html")
