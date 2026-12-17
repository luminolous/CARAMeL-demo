"""The HTTP API with a fake agent run. No Docker, no API key and no network are needed."""

import json
import time

import pytest

pytest.importorskip("minisweagent")

from fastapi.testclient import TestClient  # noqa: E402

from backend import app as backend_app  # noqa: E402
from backend import recorder as backend_recorder  # noqa: E402

TASK = "django__django-10973"


@pytest.fixture
def client(tmp_path, monkeypatch):
    def fake_run(instance, model, mode, monitor, recorder, limiter, cancel):
        recorder.emit("step", k=1)
        if mode == "enforce":  # Stands for a long run.
            cancel.wait(10)
            return {"exit_status": "Cancelled", "submission": "", "api_calls": 1}
        return {"exit_status": "Submitted", "submission": "patch", "api_calls": 1}

    original = backend_recorder.RunRecorder.__init__
    monkeypatch.setattr(
        backend_recorder.RunRecorder, "__init__", lambda self, run_id, meta: original(self, run_id, meta, tmp_path)
    )
    monkeypatch.setattr(backend_app, "RUNS_DIR", tmp_path)
    monkeypatch.setattr(backend_app, "run_agent", fake_run)
    monkeypatch.setattr(backend_app, "load_instance", lambda task_id: {"instance_id": task_id})
    monkeypatch.setattr(backend_app, "evaluate_patch", lambda *args: True)
    monkeypatch.setattr(backend_app, "remove_containers", lambda: None)
    monkeypatch.setenv("GEMINI_API_KEY", "test")
    with TestClient(backend_app.app, base_url="http://localhost") as client:
        yield client


def events(client, run_id, **headers):
    text = client.get(f"/api/runs/{run_id}/events", headers=headers).text
    return [json.loads(line[6:]) for line in text.splitlines() if line.startswith("data: ") and line != "data: {}"]


def test_health_shows_the_monitor_but_not_the_key(client):
    health = client.get("/api/health").json()
    assert health["ok"] and health["fold"] == "P1__gemini-3-flash-high"
    assert health["tau_d_per_mtok"] == pytest.approx(0.24813056, abs=1e-6)
    assert health["api_key_set"] is True


def test_a_run_is_streamed_and_can_be_resumed(client):
    run_id = client.post("/api/runs", json={"task_id": TASK}).json()["run_id"]
    received = events(client, run_id)
    assert [e["type"] for e in received] == ["status", "step", "finished", "status", "evaluation"]
    assert received[-1]["data"] == {"resolved": True}
    assert [e["seq"] for e in events(client, run_id, **{"Last-Event-ID": "2"})] == [3, 4]


def test_only_one_run_at_a_time_and_cancel(client):
    run_id = client.post("/api/runs", json={"task_id": TASK, "mode": "enforce"}).json()["run_id"]
    assert client.post("/api/runs", json={"task_id": TASK}).status_code == 409
    assert client.post(f"/api/runs/{run_id}/cancel").status_code == 200
    assert events(client, run_id)[-1]["data"]["exit_status"] == "Cancelled"
    time.sleep(0.1)
    assert client.post(f"/api/runs/{run_id}/cancel").status_code == 409


def test_invalid_requests(client, monkeypatch):
    assert client.post("/api/runs", json={"task_id": "other"}).status_code == 404
    assert client.post("/api/runs", json={"task_id": TASK, "model": "other"}).status_code == 422
    assert client.get("/api/runs/other/events").status_code == 404
    assert client.get("/api/recordings/other").status_code == 404
    monkeypatch.delenv("GEMINI_API_KEY")
    assert client.post("/api/runs", json={"task_id": TASK}).status_code == 503


def test_only_the_local_web_app_may_read_the_api(client):
    allowed = client.get("/api/tasks", headers={"Origin": "http://localhost:5173"})
    assert allowed.headers["access-control-allow-origin"] == "http://localhost:5173"
    other = client.get("/api/tasks", headers={"Origin": "https://luminolous.github.io"})
    assert "access-control-allow-origin" not in other.headers
    assert client.get("/api/tasks", headers={"Host": "example.org"}).status_code == 400
