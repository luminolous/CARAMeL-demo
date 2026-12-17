"""Event log of one live run. The log is streamed to the web app and saved, so every run can be played again."""

from __future__ import annotations

import json
import os
import re
import threading
import time
from pathlib import Path

from backend.config import RUNS_DIR

SECRET_VARIABLES = ("GEMINI_API_KEY", "OPENAI_API_KEY")
RUN_ID = re.compile(r"[A-Za-z0-9_.-]+")


def redact(text: str) -> str:
    """Remove API keys. Error messages of an HTTP client can contain the request URL with the key."""
    for name in SECRET_VARIABLES:
        if secret := os.environ.get(name):
            text = text.replace(secret, f"[{name}]")
    return text


class RunRecorder:
    """Collects events in memory for the stream and appends each one to events.jsonl."""

    def __init__(self, run_id: str, meta: dict, runs_dir: Path = RUNS_DIR) -> None:
        self.run_id = run_id
        self.directory = runs_dir / run_id
        self.directory.mkdir(parents=True)
        self.events: list[dict] = []
        self.closed = False
        self._lock = threading.Lock()
        self._started = time.time()
        self.save_json("meta.json", {"run_id": run_id, **meta})

    def emit(self, kind: str, /, **data) -> None:
        with self._lock:
            event = {"seq": len(self.events), "t": round(time.time() - self._started, 3), "type": kind, "data": data}
            line = redact(json.dumps(event, ensure_ascii=False))
            with (self.directory / "events.jsonl").open("a", encoding="utf-8", newline="\n") as file:
                file.write(line + "\n")
            # The redacted event is the one that leaves the backend.
            self.events.append(json.loads(line))

    def save_json(self, name: str, payload: dict) -> None:
        text = redact(json.dumps(payload, ensure_ascii=False, indent=1, default=str))
        (self.directory / name).write_text(text + "\n", encoding="utf-8", newline="\n")

    def close(self) -> None:
        self.closed = True


def load_recording(run_id: str, runs_dir: Path = RUNS_DIR) -> dict | None:
    """A saved run with its events, or None when it does not exist."""
    if not RUN_ID.fullmatch(run_id) or run_id.startswith("."):
        return None
    directory = runs_dir / run_id
    try:
        meta = json.loads((directory / "meta.json").read_text(encoding="utf-8"))
        lines = (directory / "events.jsonl").read_text(encoding="utf-8").splitlines()
    except OSError:
        return None
    return {**meta, "events": [json.loads(line) for line in lines]}


def list_recordings(runs_dir: Path = RUNS_DIR) -> list[dict]:
    """Saved runs without their events, newest first."""
    recordings = []
    for path in sorted(runs_dir.glob("*/meta.json"), reverse=True):
        recording = load_recording(path.parent.name, runs_dir)
        if recording is None:
            continue
        events = recording.pop("events")
        last = {event["type"]: event["data"] for event in events}
        recording["steps"] = sum(event["type"] == "step" for event in events)
        recording["exit_status"] = last.get("finished", {}).get("exit_status")
        recording["resolved"] = last.get("evaluation", {}).get("resolved")
        recordings.append(recording)
    return recordings
