"""The SWE-bench Verified tasks of the live demo."""

from __future__ import annotations

import json

from backend.config import RUNS_DIR

DATASET = "SWE-bench/SWE-bench_Verified"
CACHE = RUNS_DIR / ".cache" / "tasks.json"

# Results of the 12 recorded agents on these tasks (seen-task protocol, recall target 0.90).
TASKS = [
    {
        "task_id": "django__django-10973",
        "title": "Use subprocess.run and PGPASSWORD in the PostgreSQL client",
        "recorded": {"agents": 12, "resolved": 6, "median_steps": 24.5, "stopped_by_d": 0},
    },
    {
        "task_id": "pytest-dev__pytest-7205",
        "title": "BytesWarning when --setup-show prints a bytes parameter",
        "recorded": {"agents": 12, "resolved": 8, "median_steps": 31, "stopped_by_d": 2},
    },
    {
        "task_id": "pytest-dev__pytest-7490",
        "title": "A dynamically added xfail marker no longer ignores a failure",
        "recorded": {"agents": 12, "resolved": 5, "median_steps": 41.5, "stopped_by_d": 8},
    },
]
TASK_IDS = [task["task_id"] for task in TASKS]


def load_instance(task_id: str) -> dict:
    """The SWE-bench instance. The first call downloads the demo tasks and keeps them in a git-ignored cache."""
    if not CACHE.exists():
        from datasets import load_dataset

        rows = [dict(row) for row in load_dataset(DATASET, split="test") if row["instance_id"] in TASK_IDS]
        if len(rows) != len(TASK_IDS):
            raise RuntimeError(f"{DATASET} does not contain all demo tasks.")
        CACHE.parent.mkdir(parents=True, exist_ok=True)
        CACHE.write_text(json.dumps(rows, default=str), encoding="utf-8")
    instances = {row["instance_id"]: row for row in json.loads(CACHE.read_text(encoding="utf-8"))}
    return instances[task_id]
