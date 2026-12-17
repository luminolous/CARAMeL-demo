"""Runs mini-SWE-agent on one SWE-bench task and gives every step to the monitor."""

from __future__ import annotations

import copy
import os
import subprocess
import threading
from collections.abc import Callable
from typing import Literal

os.environ.setdefault("MSWEA_SILENT_STARTUP", "1")

import litellm.cost_calculator  # noqa: E402, F401  (mini-SWE-agent uses it, but litellm does not load it itself)
from minisweagent.agents.default import DefaultAgent  # noqa: E402
from minisweagent.config import builtin_config_dir, get_config_from_spec  # noqa: E402
from minisweagent.environments.docker import DockerEnvironment  # noqa: E402
from minisweagent.exceptions import FormatError, InterruptAgentFlow, LimitsExceeded, Submitted  # noqa: E402
from minisweagent.models.litellm_model import LitellmModel  # noqa: E402

from backend.monitor import Monitor  # noqa: E402
from backend.rate_limit import DailyQuotaExceeded, RateLimiter  # noqa: E402
from backend.recorder import RunRecorder, redact  # noqa: E402

Mode = Literal["shadow", "enforce"]

# Every container of this app has the label, so leftovers can be removed without touching other containers.
CONTAINER_LABEL = "caramel-demo=1"
OUTPUT_TOO_LONG = "The output of your last command was too long."


class RunCancelled(InterruptAgentFlow):
    """The user cancelled the run, or the backend is closing."""


class StoppedByMonitor(InterruptAgentFlow):
    """The value rule stopped the run in enforce mode."""


def _exit_message(status: str, content: str) -> dict:
    return {"role": "exit", "content": content, "extra": {"exit_status": status, "submission": ""}}


def agent_config(model_name: str) -> dict:
    """The SWE-bench config of mini-SWE-agent 2.1.0, with the model settings of the recorded Gemini runs."""
    config = copy.deepcopy(get_config_from_spec(str(builtin_config_dir / "benchmarks" / "swebench.yaml")))
    config["model"]["model_name"] = model_name
    config["model"]["model_kwargs"] |= {"temperature": None, "reasoning_effort": "high"}
    config["environment"].pop("environment_class")
    return config


class PacedModel(LitellmModel):
    """LitellmModel that stays inside the rate limits. Its own retry adds exponential back-off on HTTP 429."""

    abort_exceptions = [*LitellmModel.abort_exceptions, DailyQuotaExceeded, RunCancelled]

    def __init__(self, *, limiter: RateLimiter, check: Callable[[], None], **kwargs) -> None:
        super().__init__(**kwargs)
        self._limiter, self._check = limiter, check
        self._expected_tokens = 4_000

    def _query(self, messages: list[dict], **kwargs):
        ticket = self._limiter.acquire(self._expected_tokens, self._check)
        response = super()._query(messages, **kwargs)
        self._limiter.settle(ticket, response.usage.prompt_tokens)
        # The next request repeats this prompt and adds the answer and its output.
        self._expected_tokens = response.usage.total_tokens + 2_000
        return response


class MonitoredAgent(DefaultAgent):
    """DefaultAgent that reports each step. The agent itself gets no information from the monitor."""

    def __init__(self, *args, monitor: Monitor, recorder: RunRecorder, limiter: RateLimiter, mode: Mode,
                 check: Callable[[], None], **kwargs) -> None:
        super().__init__(*args, **kwargs)
        self._monitor, self._recorder, self._limiter = monitor, recorder, limiter
        self._mode, self._check = mode, check
        self._fired: set[str] = set()

    def step(self) -> list[dict]:
        self._check()
        try:
            observations = super().step()
        except Submitted:
            self._report(finished=True)
            raise
        except FormatError as error:
            self._recorder.emit("scaffold_warning", kind="format_error", text=error.messages[0]["content"])
            raise
        except LimitsExceeded:
            kind = "step_limit" if 0 < self.config.step_limit <= self.n_calls else "cost_limit"
            self._recorder.emit("limit", kind=kind)
            raise
        self._report(finished=False)
        return observations

    def _once(self, name: str) -> bool:
        first = name not in self._fired
        self._fired.add(name)
        return first

    def _report(self, finished: bool) -> None:
        result = self._monitor.evaluate(self.messages, finished)
        k = result["k"]
        log_fields = ("k", "thought", "action", "obs", "rc", "obs_status", "error_type", "test_result", "is_write",
                      "format_error", "timeout", "tokens_in", "tokens_out", "used_mtok")
        monitor_fields = ("k", "p_prime", "c_hat_mtok", "ratio_per_mtok", "features", "contrib_share",
                          "rule_d_fires", "rule_b_fires")
        self._recorder.emit("step", **{name: result[name] for name in log_fields}, finished=finished)
        self._recorder.emit("monitor", **{name: result[name] for name in monitor_fields}, finished=finished)
        self._recorder.emit("quota", **self._limiter.usage())

        if result["timeout"]:
            self._recorder.emit("scaffold_warning", kind="timeout", k=k)
        if OUTPUT_TOO_LONG in result["obs"]:
            self._recorder.emit("scaffold_warning", kind="output_too_long", k=k)
        if result["over_budget"] and not finished and self._once("budget"):
            self._recorder.emit("limit", kind="token_budget", k=k)
        for rule in ("b", "d"):
            if result[f"rule_{rule}_fires"] and self._once(rule):
                enforced = rule == "d" and self._mode == "enforce"
                self._recorder.emit("stopped", k=k, rule=rule, enforced=enforced, p_prime=result["p_prime"],
                                    c_hat_mtok=result["c_hat_mtok"], ratio_per_mtok=result["ratio_per_mtok"])
                if enforced:
                    raise StoppedByMonitor(_exit_message("StoppedByMonitor", f"Value rule stopped the run at step {k}."))


def docker(*arguments: str, timeout: float | None = 60) -> subprocess.CompletedProcess:
    return subprocess.run(["docker", *arguments], capture_output=True, text=True, timeout=timeout)


def remove_containers() -> None:
    """Remove the agent containers of this app. Containers of other programs do not have the label."""
    try:
        ids = docker("ps", "--all", "--quiet", "--filter", f"label={CONTAINER_LABEL}").stdout.split()
        if ids:
            docker("rm", "--force", *ids)
    except (OSError, subprocess.TimeoutExpired):
        pass  # Docker is not available, so there is nothing to remove.


def ensure_image(image: str, recorder: RunRecorder) -> None:
    if docker("image", "inspect", image).returncode == 0:
        return
    recorder.emit("status", text="Downloading the Docker image of this task. This happens once.")
    result = docker("pull", "--quiet", image, timeout=None)
    if result.returncode != 0:
        raise RuntimeError(f"docker pull failed: {result.stderr.strip()}")


def run_agent(instance: dict, model_name: str, mode: Mode, monitor: Monitor, recorder: RunRecorder,
              limiter: RateLimiter, cancel: threading.Event) -> dict:
    """Run the agent to its end. Returns its exit status and patch, and saves the trajectory."""

    def check() -> None:
        if cancel.is_set():
            raise RunCancelled(_exit_message("Cancelled", "The run was cancelled."))

    config = agent_config(model_name)
    ensure_image(instance["image"], recorder)
    check()
    recorder.emit("status", text="Starting the container.")
    environment = DockerEnvironment(
        **config["environment"], image=instance["image"], run_args=["--rm", "--label", CONTAINER_LABEL]
    )
    model = PacedModel(**config["model"], limiter=limiter, check=check)
    agent = MonitoredAgent(model, environment, monitor=monitor, recorder=recorder, limiter=limiter, mode=mode,
                           check=check, **config["agent"])
    recorder.emit("status", text="The agent is running.")
    try:
        info = agent.run(instance["problem_statement"])
        return {"exit_status": info["exit_status"], "submission": info["submission"], "api_calls": agent.n_calls}
    except Exception as error:
        raise RuntimeError(redact(f"{type(error).__name__}: {error}")) from None
    finally:
        recorder.save_json("trajectory.json", agent.save(None, {"instance_id": instance["instance_id"]}))
        docker("rm", "--force", environment.container_id)
        environment.container_id = None
