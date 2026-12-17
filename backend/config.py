"""Paths and settings of the live mode. Nothing here contains a secret: API keys stay in `.env`."""

from __future__ import annotations

import os
import sys
from pathlib import Path

from dotenv import load_dotenv

# The sibling repositories are read-only, so importing from them must not write __pycache__.
sys.dont_write_bytecode = True

REPO_ROOT = Path(__file__).resolve().parents[1]
RUNS_DIR = REPO_ROOT / "backend" / "runs"

load_dotenv(REPO_ROOT / ".env")


def _sibling(variable: str, default: str) -> Path:
    path = (REPO_ROOT / os.environ.get(variable, default)).resolve()
    if not path.is_dir():
        raise RuntimeError(f"{path} does not exist. Check {variable} in .env.")
    return path


MAIN_DIR = _sibling("CARAMEL_MAIN_DIR", "../CARAMeL-main")
AUDIT_DIR = _sibling("CARAMEL_AUDIT_DIR", "../CARAMeL-data-audit")

# DM13: heads trained without any run of this agent, and the thresholds of the same fold.
FOLD = "P1__gemini-3-flash-high"
RHO = 0.90
K_MIN = 3
