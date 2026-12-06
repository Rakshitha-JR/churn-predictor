"""Run Churnlens on the local loopback interface."""

import os
import sys
from importlib.util import find_spec
from pathlib import Path

local_packages = Path(__file__).resolve().parents[1] / ".python-packages"
if local_packages.is_dir() and find_spec("uvicorn") is None:
    sys.path.insert(0, str(local_packages))

import uvicorn

if __name__ == "__main__":
    uvicorn.run("backend.main:app", host="127.0.0.1", port=int(os.environ.get("CHURNLENS_PORT", "8000")))
