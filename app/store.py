import json
import os
import threading
from datetime import datetime, timezone
from pathlib import Path

from . import config

_LOCK = threading.RLock()
_IMPORT_LOCK = threading.Lock()


def ensure_dirs():
    config.DATA_DIR.mkdir(parents=True, exist_ok=True)
    config.DATASETS_DIR.mkdir(parents=True, exist_ok=True)
    config.TMP_DIR.mkdir(parents=True, exist_ok=True)


def _atomic_write(path: Path, data):
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, path)


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def read_state():
    ensure_dirs()
    if config.STATE_FILE.exists():
        try:
            return json.loads(config.STATE_FILE.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {"active": None, "previous": None, "imports": []}


def write_state(state):
    with _LOCK:
        _atomic_write(config.STATE_FILE, state)


def update_state(fn):
    with _LOCK:
        state = read_state()
        result = fn(state)
        _atomic_write(config.STATE_FILE, state)
        return result


def dataset_path(import_id):
    return config.DATASETS_DIR / f"{import_id}.duckdb"


def get_active():
    state = read_state()
    return state.get("active")


def get_import(import_id):
    for item in read_state().get("imports", []):
        if item.get("id") == import_id:
            return item
    return None


def update_import(import_id, persist=True, **fields):
    def mutate(state):
        for item in state.get("imports", []):
            if item.get("id") == import_id:
                item.update(fields)
                return item
        return None
    if persist:
        return update_state(mutate)
    with _LOCK:
        state = read_state()
        for item in state.get("imports", []):
            if item.get("id") == import_id:
                item.update(fields)
                return item
    return None


def add_import(entry):
    def mutate(state):
        state.setdefault("imports", []).insert(0, entry)
        state["imports"] = state["imports"][:50]
    update_state(mutate)


def activate(import_id):
    def mutate(state):
        if state.get("active") != import_id:
            prev = state.get("active")
            state["previous"] = prev
            state["active"] = import_id
        return state.get("active")
    return update_state(mutate)


def import_lock():
    return _IMPORT_LOCK


def cleanup_dataset(id_):
    p = dataset_path(id_)
    try:
        if p.exists():
            p.unlink()
    except Exception:
        pass


def _read_settings_file():
    if config.SETTINGS_FILE.exists():
        try:
            return json.loads(config.SETTINGS_FILE.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {}


def read_settings():
    data = {"hrMax": None, "sleepTargetMin": 480, "hrZones": None, "theme": "dark"}
    data.update(_read_settings_file())
    if config.HR_MAX_ENV:
        try:
            data["hrMax"] = float(config.HR_MAX_ENV)
        except ValueError:
            pass
    if config.HR_ZONES_ENV:
        try:
            data["hrZones"] = [float(x) for x in config.HR_ZONES_ENV.split(",") if x.strip()]
        except ValueError:
            pass
    return data


def write_settings(patch):
    current = read_settings()
    for key in ("hrMax", "sleepTargetMin", "theme"):
        if key in patch:
            current[key] = patch[key]
    _atomic_write(config.SETTINGS_FILE, {
        "hrMax": current.get("hrMax"),
        "sleepTargetMin": current.get("sleepTargetMin", 480),
        "theme": current.get("theme", "dark"),
    })
    return read_settings()


def reset_stale_imports():
    def mutate(state):
        for item in state.get("imports", []):
            if item.get("status") in ("queued", "running"):
                item["status"] = "interrupted"
                item["finishedAt"] = now_iso()
                item["error"] = {"code": "interrupted", "message": "Сервис был перезапущен во время импорта"}
    update_state(mutate)
