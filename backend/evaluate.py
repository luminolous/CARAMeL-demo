"""Runs the SWE-bench harness on the final patch."""

from __future__ import annotations

import json
import subprocess
import sys
import threading
from pathlib import Path


class EvaluationFailed(RuntimeError):
    """The harness gave no result, so the outcome of the run is unknown."""


def evaluate_patch(instance: dict, patch: str, directory: Path, cancel: threading.Event) -> bool:
    """Return whether the patch resolves the task. All harness files go to `directory`."""
    if not patch.strip():
        return False  # As in the harness: an empty patch never resolves a task.

    task_id = instance["instance_id"]
    directory.mkdir(parents=True, exist_ok=True)
    (directory / "dataset.json").write_text(json.dumps([instance]), encoding="utf-8")
    prediction = {"instance_id": task_id, "model_name_or_path": "live", "model_patch": patch}
    (directory / "predictions.json").write_text(json.dumps([prediction]), encoding="utf-8")

    command = [
        sys.executable, "-m", "swebench.harness.run_evaluation",
        "--dataset_name", "dataset.json", "--predictions_path", "predictions.json",
        "--instance_ids", task_id, "--run_id", "live", "--max_workers", "1",
    ]
    with (directory / "harness.log").open("w", encoding="utf-8") as log:
        process = subprocess.Popen(command, cwd=directory, stdout=log, stderr=subprocess.STDOUT)
        while process.poll() is None:
            if cancel.wait(0.5):
                process.terminate()
                process.wait(timeout=30)
                raise EvaluationFailed("The evaluation was cancelled.")

    reports = list(directory.glob(f"logs/run_evaluation/live/live/{task_id}/report.json"))
    if len(reports) != 1:
        raise EvaluationFailed("The SWE-bench harness did not write a report. See evaluation/harness.log.")
    return bool(json.loads(reports[0].read_text(encoding="utf-8"))[task_id]["resolved"])
