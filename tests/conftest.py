import os
import pathlib
import sys
import tempfile

os.environ["DATA_DIR"] = tempfile.mkdtemp(prefix="salus-test-data-")
os.environ["TZ"] = "Europe/Moscow"

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tests" / "fixtures"))
