"""Local backend of the live mode. It only listens on this computer and is never part of the public site.

Start it with: uv run --group live uvicorn backend.app:app --port 8000
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import signal
import threading
import uuid
from collections.abc import Callable
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Literal

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from starlette.middleware.trustedhost import TrustedHostMiddleware

from backend.agent_runner import agent_config, remove_containers, run_agent
from backend.config import FOLD, K_MIN, RUNS_DIR
from backend.evaluate import EvaluationFailed, evaluate_patch
from backend.monitor import FEATURE_LABELS, Monitor
from backend.rate_limit import RateLimiter
from backend.recorder import RunRecorder, list_recordings, load_recording, redact
from backend.tasks import TASK_IDS, TASKS, load_instance

logger = logging.getLogger("uvicorn.error")

MODEL = "gemini/gemini-3.5-flash-lite"
WEB_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173"]
POLL_SECONDS = 0.2
KEEP_ALIVE_SECONDS = 15


class RunRequest(BaseModel):
    task_id: str
    model: str = MODEL
    mode: Literal["shadow", "enforce"] = "shadow"


class LiveRuns:
    """Runs of this session. Only one run is active at a time, because they share the quota and the computer."""

    def __init__(self) -> None:
        self.monitor = Monitor()
        self.limiter = RateLimiter(RUNS_DIR / ".cache" / "quota.json")
        self.recorders: dict[str, RunRecorder] = {}
        self.closing = False
        self._cancel = threading.Event()
        self._active_id: str | None = None
        self._thread: threading.Thread | None = None
        self._lock = threading.Lock()

    @property
    def active_id(self) -> str | None:
        return self._active_id if self._thread is not None and self._thread.is_alive() else None

    def start(self, request: RunRequest) -> str:
        with self._lock:
            if self.active_id is not None:
                raise HTTPException(409, f"Run {self.active_id} is still active.")
            started = datetime.now(timezone.utc)
            run_id = f"{started:%Y%m%d-%H%M%S}-{request.task_id}-{uuid.uuid4().hex[:4]}"
            meta = {
                "task_id": request.task_id, "model": request.model, "mode": request.mode,
                "started_at": started.isoformat(timespec="seconds"), **self.monitor_info(),
            }
            recorder = RunRecorder(run_id, meta)
            self._cancel = threading.Event()
            self._active_id = run_id
            self.recorders[run_id] = recorder
            self._thread = threading.Thread(target=self._run, args=(request, recorder, self._cancel), daemon=True)
            self._thread.start()
            return run_id

    def monitor_info(self) -> dict:
        return {
            "fold": FOLD, "k_min": K_MIN, "tau_d_per_mtok": self.monitor.tau_d * 1e6, "tau_b": self.monitor.tau_b,
            "budget_token_mtok": self.monitor.budget_tokens / 1e6, "feature_labels": FEATURE_LABELS,
            "step_limit": agent_config(MODEL)["agent"]["step_limit"],
        }

    def _run(self, request: RunRequest, recorder: RunRecorder, cancel: threading.Event) -> None:
        try:
            recorder.emit("status", text="Preparing the task.")
            instance = load_instance(request.task_id)
            result = run_agent(instance, request.model, request.mode, self.monitor, recorder, self.limiter, cancel)
            recorder.emit("finished", **result)
            if result["exit_status"] == "Submitted":
                recorder.emit("status", text="Running the SWE-bench tests on the patch.")
                resolved = evaluate_patch(instance, result["submission"], recorder.directory / "evaluation", cancel)
                recorder.emit("evaluation", resolved=resolved)
        except EvaluationFailed as error:
            recorder.emit("error", text=str(error))
        except Exception as error:  # The web app must always learn why a run ended.
            logger.exception("Run %s failed", recorder.run_id)
            recorder.emit("error", text=redact(str(error)))
        finally:
            recorder.close()

    def cancel(self, run_id: str) -> None:
        if run_id != self.active_id:
            raise HTTPException(409, "This run is not active.")
        self._cancel.set()

    def begin_close(self) -> None:
        """Tell the active run and the open event streams to end."""
        self.closing = True
        self._cancel.set()

    def close(self) -> None:
        """Stop the active run and remove its container."""
        self.begin_close()
        if self._thread is not None:
            self._thread.join(timeout=5)
        remove_containers()


def _call_before(number: int, action: Callable[[], None]) -> None:
    """Run `action` before the current handler of a signal."""
    previous = signal.getsignal(number)

    def handler(received, frame) -> None:
        action()
        if callable(previous):
            previous(received, frame)

    signal.signal(number, handler)


@asynccontextmanager
async def lifespan(app: FastAPI):
    remove_containers()  # Left over from a backend that was killed.
    runs = app.state.runs = LiveRuns()
    if threading.current_thread() is threading.main_thread():
        # uvicorn waits for open event streams before it ends the lifespan, so they must learn about Ctrl+C directly.
        for number in (signal.SIGINT, signal.SIGTERM):
            _call_before(number, runs.begin_close)
    yield
    runs.close()


app = FastAPI(title="CARAMeL live mode", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=WEB_ORIGINS, allow_methods=["GET", "POST"], allow_headers=["*"])
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1"])


@app.get("/api/health")
def health(request: Request) -> dict:
    runs: LiveRuns = request.app.state.runs
    return {
        "ok": True, "model": MODEL, "api_key_set": bool(os.environ.get("GEMINI_API_KEY")),
        "active_run": runs.active_id, "quota": runs.limiter.usage(), **runs.monitor_info(),
    }


@app.get("/api/tasks")
def tasks() -> list[dict]:
    return TASKS


@app.post("/api/runs")
def start_run(body: RunRequest, request: Request) -> dict:
    if body.task_id not in TASK_IDS:
        raise HTTPException(404, "Unknown task.")
    if body.model != MODEL:
        raise HTTPException(422, f"Only {MODEL} is available.")
    if not os.environ.get("GEMINI_API_KEY"):
        raise HTTPException(503, "GEMINI_API_KEY is not set in .env.")
    return {"run_id": request.app.state.runs.start(body)}


@app.post("/api/runs/{run_id}/cancel")
def cancel_run(run_id: str, request: Request) -> dict:
    request.app.state.runs.cancel(run_id)
    return {"ok": True}


@app.get("/api/runs/{run_id}/events")
async def run_events(run_id: str, request: Request) -> StreamingResponse:
    """All events of the run from the start, then the new ones. A reconnecting browser continues where it was."""
    runs: LiveRuns = request.app.state.runs
    recorder = runs.recorders.get(run_id)
    if recorder is None:
        raise HTTPException(404, "Unknown run.")
    last_id = request.headers.get("last-event-id", "")
    position = int(last_id) + 1 if last_id.isdecimal() else 0

    async def stream():
        sent, idle = position, 0.0
        while True:
            closed = recorder.closed  # Read before the events, so no event is lost at the end.
            for event in recorder.events[sent:]:
                yield f"id: {event['seq']}\nevent: {event['type']}\ndata: {json.dumps(event, ensure_ascii=False)}\n\n"
                sent, idle = sent + 1, 0.0
            if closed:
                yield "event: end\ndata: {}\n\n"
                return
            if runs.closing:
                return
            await asyncio.sleep(POLL_SECONDS)
            idle += POLL_SECONDS
            if idle >= KEEP_ALIVE_SECONDS:
                yield ": keep-alive\n\n"
                idle = 0.0

    return StreamingResponse(stream(), media_type="text/event-stream", headers={"Cache-Control": "no-cache"})


@app.get("/api/recordings")
def recordings() -> list[dict]:
    return list_recordings()


@app.get("/api/recordings/{run_id}")
def recording(run_id: str) -> dict:
    result = load_recording(run_id)
    if result is None:
        raise HTTPException(404, "Unknown recording.")
    return result
