import os
from pathlib import Path
from zoneinfo import ZoneInfo

DATA_DIR = Path(os.getenv("DATA_DIR", "/data"))
PORT = int(os.getenv("PORT", "8080"))
TZ_NAME = os.getenv("TZ", "Europe/Moscow")
TZ = ZoneInfo(TZ_NAME)
MAX_UPLOAD_MB = int(os.getenv("MAX_UPLOAD_MB", "0"))  # 0 = без ограничения размера загрузки
HR_ZONES_ENV = os.getenv("HR_ZONES", "").strip()
HR_MAX_ENV = os.getenv("HR_MAX", "").strip()
APP_VERSION = "1.0.0"

DATASETS_DIR = DATA_DIR / "datasets"
TMP_DIR = DATA_DIR / "tmp"
STATE_FILE = DATA_DIR / "state.json"
SETTINGS_FILE = DATA_DIR / "settings.json"
