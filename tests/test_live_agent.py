"""The agent loop with a fake model and a fake container. The replies and outputs come from a recorded run."""

import json
import threading

import pytest

pytest.importorskip("minisweagent")

from minisweagent.exceptions import FormatError, Submitted  # noqa: E402

from backend.agent_runner import MonitoredAgent, PacedModel, RunCancelled, _exit_message, agent_config  # noqa: E402
from backend.config import AUDIT_DIR  # noqa: E402
from backend.monitor import Monitor  # noqa: E402
from backend.rate_limit import RateLimiter  # noqa: E402
from backend.recorder import RunRecorder, list_recordings, load_recording  # noqa: E402

TASK = "pytest-dev__pytest-7490"
TRAJECTORY = (
    AUDIT_DIR / f"data/raw/bash-only/20260217_mini-v2.0.0_gemini-3-flash-high/trajs/{TASK}/{TASK}.traj.json"
)
pytestmark = pytest.mark.skipif(not TRAJECTORY.exists(), reason="recorded trajectories are not available")


class RecordedModel:
    """Gives the recorded replies, and the recorded observation messages instead of rendering new ones."""

    def __init__(self, messages, format_error_at=None):
        self.replies = [m for m in messages if m["role"] == "assistant"]
        self.outputs = {m["tool_call_id"]: m for m in messages if m["role"] == "tool"}
        self.format_error_at = format_error_at
        self.calls = 0

    def query(self, messages):
        self.calls += 1
        if self.calls == self.format_error_at:
            self.format_error_at, self.calls = None, self.calls - 1
            raise FormatError({"role": "user", "content": "No tool calls", "extra": {"interrupt_type": "FormatError"}})
        return self.replies[self.calls - 1]

    def format_message(self, **kwargs):
        return kwargs

    def format_observation_messages(self, message, outputs, template_vars=None):
        return [self.outputs[action["tool_call_id"]] for action in message["extra"]["actions"]]

    def get_template_vars(self):
        return {}

    def serialize(self):
        return {}


class RecordedEnvironment:
    def execute(self, action):
        if "COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT" in action["command"]:
            raise Submitted({"role": "exit", "content": "patch",
                             "extra": {"exit_status": "Submitted", "submission": "patch"}})
        return {}

    def get_template_vars(self):
        return {}

    def serialize(self):
        return {}


@pytest.fixture(scope="module")
def messages():
    return json.loads(TRAJECTORY.read_text(encoding="utf-8"))["messages"]


@pytest.fixture(scope="module")
def monitor():
    return Monitor()


def run(tmp_path, messages, monitor, mode, cancel_after=None, **model_options):
    recorder = RunRecorder("run", {"task_id": TASK}, tmp_path)
    cancel = threading.Event()

    def check():
        if cancel_after is not None and sum(e["type"] == "step" for e in recorder.events) >= cancel_after:
            cancel.set()
        if cancel.is_set():
            raise RunCancelled(_exit_message("Cancelled", "cancelled"))

    agent = MonitoredAgent(
        RecordedModel(messages, **model_options), RecordedEnvironment(), monitor=monitor, recorder=recorder,
        limiter=RateLimiter(tmp_path / "quota.json"), mode=mode, check=check, **agent_config("test")["agent"],
    )
    info = agent.run("task")
    recorder.emit("finished", exit_status=info["exit_status"])
    return info, recorder


def of_type(recorder, kind):
    return [e["data"] for e in recorder.events if e["type"] == kind]


def test_shadow_mode_reports_the_stop_and_goes_on(tmp_path, messages, monitor):
    info, recorder = run(tmp_path, messages, monitor, "shadow")
    assert info["exit_status"] == "Submitted"
    steps = of_type(recorder, "step")
    assert [s["k"] for s in steps] == list(range(1, 49))
    assert [s["finished"] for s in steps].count(True) == 1 and steps[-1]["finished"]
    stops = [s for s in of_type(recorder, "stopped") if s["rule"] == "d"]
    assert [(s["k"], s["enforced"]) for s in stops] == [(3, False)]  # the recorded stop step of this run


def test_enforce_mode_ends_the_run_at_the_stop(tmp_path, messages, monitor):
    info, recorder = run(tmp_path, messages, monitor, "enforce")
    assert info["exit_status"] == "StoppedByMonitor"
    assert len(of_type(recorder, "step")) == 3
    assert of_type(recorder, "stopped")[-1]["enforced"] is True


def test_a_format_error_is_reported_and_reaches_the_next_step(tmp_path, messages, monitor):
    _, recorder = run(tmp_path, messages, monitor, "shadow", format_error_at=5)
    assert [w["kind"] for w in of_type(recorder, "scaffold_warning")].count("format_error") == 1
    assert [s["k"] for s in of_type(recorder, "step") if s["format_error"]] == [5]


def test_cancel_ends_the_run(tmp_path, messages, monitor):
    info, recorder = run(tmp_path, messages, monitor, "shadow", cancel_after=2)
    assert info["exit_status"] == "Cancelled"
    assert len(of_type(recorder, "step")) == 2


def test_recordings_are_saved_without_api_keys(tmp_path, monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "not-a-real-key")
    recorder = RunRecorder("run", {"task_id": TASK}, tmp_path)
    recorder.emit("error", text="GET https://example.org/?key=not-a-real-key failed")
    recorder.save_json("trajectory.json", {"error": "not-a-real-key"})
    for path in (tmp_path / "run").iterdir():
        assert "not-a-real-key" not in path.read_text(encoding="utf-8")
    assert load_recording("run", tmp_path)["events"][0]["type"] == "error"
    assert [r["run_id"] for r in list_recordings(tmp_path)] == ["run"]
    assert load_recording("../run", tmp_path) is None


def test_the_agent_uses_the_recorded_config(messages):
    recorded = json.loads(TRAJECTORY.read_text(encoding="utf-8"))["info"]["config"]
    live = agent_config(recorded["model"]["model_name"])
    for part in ("agent", "model", "environment"):
        for name, value in live[part].items():
            assert value == recorded[part][name], f"{part}.{name}"


def test_a_reply_updates_the_quota_and_has_a_cost(tmp_path, monkeypatch):
    import litellm

    call = {"id": "1", "type": "function", "function": {"name": "bash", "arguments": '{"command": "ls"}'}}
    reply = litellm.ModelResponse(
        choices=[{"message": {"role": "assistant", "content": "Look around.", "tool_calls": [call]}}],
        usage={"prompt_tokens": 1000, "completion_tokens": 100, "total_tokens": 1100},
    )
    monkeypatch.setattr(litellm, "completion", lambda **kwargs: reply)
    limiter = RateLimiter(tmp_path / "quota.json")
    model = PacedModel(**agent_config("gemini/gemini-3.5-flash-lite")["model"], limiter=limiter, check=lambda: None)
    message = model.query([{"role": "user", "content": "task"}])
    assert message["extra"]["cost"] > 0
    assert message["extra"]["actions"][0]["command"] == "ls"
    assert limiter.usage()["tokens_per_minute"]["used"] == 1000
