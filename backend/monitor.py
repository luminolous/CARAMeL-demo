"""The CARAMeL monitor for a live run.

Parsing, features and heads are the research code, imported from the sibling repositories. This module only connects
them, so that a live run gets the same numbers as a recorded one (tests/test_feature_parity.py).
"""

from __future__ import annotations

import importlib.util
import json
import sys
from collections import Counter

import lightgbm as lgb
import numpy as np
import pandas as pd

from backend.config import AUDIT_DIR, FOLD, K_MIN, MAIN_DIR, RHO

for source in (MAIN_DIR / "src", AUDIT_DIR / "src"):
    if str(source) not in sys.path:
        sys.path.insert(0, str(source))

from adapters.minisweagent import is_step_message, iter_steps  # noqa: E402
from caramel.features import build_base_features  # noqa: E402
from caramel.heads import CostHead, StackedSuccessHead  # noqa: E402
from step_rules import ActionRules, ObsRules, args_hash  # noqa: E402

X1 = "x1_main/2026-11-24_x1"
STACK_COLUMN = StackedSuccessHead.STACK_COL

# Features that are easy to explain, with the labels of the public replay.
FEATURE_LABELS = {
    "beh_n_edit": "file edits so far",
    "beh_n_test": "test commands so far",
    "beh_n_error": "commands with error",
    "beh_repeat_last10": "repeated commands in the last 10 steps",
    "beh_streak_no_write": "steps in a row without a file write",
    "cost_log_c_tok": "tokens used so far (log)",
    "cost_log_tokens_in": "input tokens of this step (log)",
}


def _load_step_builder():
    """`_steps_light` of the script that built steps.parquet. The script is not a package, so it is loaded by path."""
    spec = importlib.util.spec_from_file_location("d0_02_build_steps", AUDIT_DIR / "scripts/d0_02_build_steps.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module._steps_light


_steps_light = _load_step_builder()


class StepParser:
    """Turns the messages of a mini-SWE-agent run into rows with the schema of steps.parquet."""

    def __init__(self) -> None:
        self._actions, self._observations = ActionRules(), ObsRules()

    def parse(self, messages: list[dict]) -> tuple[pd.DataFrame, list[dict]]:
        """Return one row per step, and the thought, command and output text of each step."""
        texts: list[dict] = []
        rows = []
        used, previous_in = 0, None
        for row in _steps_light(iter_steps(messages), self._actions, self._observations, args_hash, texts, Counter()):
            if row["_u"] is None:
                raise ValueError(f"Step {row['step']} has no token usage, so the monitor cannot work.")
            used += row["_u"]
            row["c_tok"] = used
            row["ctx_growth_tok"] = None if previous_in is None else row["tokens_in"] - previous_in
            previous_in = row["tokens_in"]
            rows.append({key: value for key, value in row.items() if not key.startswith("_")})
        return pd.DataFrame(rows), texts


class Monitor:
    """Scores the steps of one run with the heads and thresholds of one fold."""

    def __init__(self, fold: str = FOLD, rho: float = RHO) -> None:
        self.fold = fold
        models = MAIN_DIR / "artifacts/models" / X1 / fold
        success = lgb.Booster(model_file=str(models / "success_stack.txt"))
        cost = lgb.Booster(model_file=str(models / "cost_H3.txt"))

        # The heads are built from the saved boosters, which fix the order of the features.
        self._cost = CostHead("H3", cost.feature_name())
        self._cost.booster_ = cost
        self._cost.state_ = json.loads((models / "cost_H3_state.json").read_text(encoding="utf-8"))
        self._success = StackedSuccessHead([c for c in success.feature_name() if c != STACK_COLUMN])
        self._success.booster_ = success

        self.model_features = cost.feature_name()

        outcomes = pd.read_parquet(
            MAIN_DIR / "results" / X1 / "outcomes.parquet",
            columns=["config", "rho", "theta"],
            filters=[("fold_id", "==", fold.replace("__", ":")), ("config", "in", ["b", "d", "budget_token"])],
        )
        theta = outcomes[np.isclose(outcomes["rho"], rho)].groupby("config")["theta"].unique()
        if any(len(values) != 1 for values in theta) or len(theta) != 3:
            raise RuntimeError(f"Fold {fold} does not have one threshold per rule at recall target {rho}.")
        self.tau_d = float(theta["d"][0])
        # Rule (b) is stored as "stop when 1 - p' >= theta", the token budget with a minus sign.
        self.tau_b = 1 - float(theta["b"][0])
        self.budget_tokens = -float(theta["budget_token"][0])
        self._parser = StepParser()

    def features(self, messages: list[dict]) -> tuple[pd.DataFrame, pd.DataFrame, list[dict]]:
        """Return the step rows, the model features of every step, and the texts."""
        steps, texts = self._parser.parse(messages)
        # The research code expects these keys. Their values never reach the models.
        steps = steps.assign(run_id="live", agent_id="live", instance_id="live")
        return steps, build_base_features(steps), texts

    def score(self, messages: list[dict]) -> tuple[pd.DataFrame, pd.DataFrame, list[dict]]:
        """Return the step rows with ĉ (`c_hat`, tokens) and p' (`p_prime`), the model input, and the texts."""
        steps, features, texts = self.features(messages)
        inputs = features.assign(c_tok=steps["c_tok"].to_numpy())
        self._set_categories(inputs)
        c_hat = self._cost.predict(inputs)
        p_prime = self._success.predict(inputs, c_hat)
        model_input = inputs.assign(**{STACK_COLUMN: np.log1p(c_hat)})[self._success.features]
        return steps.assign(c_hat=c_hat, p_prime=p_prime), model_input, texts

    def _set_categories(self, inputs: pd.DataFrame) -> None:
        """Use the categories of the training data. Error types that are rare there are merged into "rare"."""
        booster = self._success.booster_
        names = [c for c in booster.feature_name() if c in inputs and isinstance(inputs[c].dtype, pd.CategoricalDtype)]
        for name, categories in zip(names, booster.pandas_categorical, strict=True):
            values = inputs[name].astype(object)
            if name == "beh_last_error_type":
                values = values.where(values.isin(categories), "rare")
            inputs[name] = pd.Categorical(values, categories=categories)

    def _contribution_shares(self, model_input: pd.DataFrame) -> dict[str, float]:
        """Share of each feature group in the last p' prediction, from absolute LightGBM contributions."""
        values = np.abs(self._success.booster_.predict(model_input.tail(1), pred_contrib=True)[0, :-1])
        group = np.array(["c_hat" if c == STACK_COLUMN else c.split("_", 1)[0] for c in model_input.columns])
        return {
            name: float(values[group == key].sum() / values.sum())
            for name, key in (("behaviour", "beh"), ("cost", "cost"), ("c_hat", "c_hat"))
        }

    def evaluate(self, messages: list[dict], finished: bool = False) -> dict:
        """Score the last step of `messages`.

        Uses the field names of `steps` in the public run files. `finished` means that the agent ended the run with
        this step: the rules do not decide there, as in the research evaluation.
        """
        steps, model_input, texts = self.score(messages)
        step, text = steps.iloc[-1], texts[-1]
        k, c_hat, p_prime = int(step["step"]), float(step["c_hat"]), float(step["p_prime"])
        decides = k >= K_MIN and not finished
        row = model_input.iloc[-1]

        def optional(value):
            return None if pd.isna(value) else value

        return {
            "k": k,
            "p_prime": p_prime,
            "c_hat_mtok": c_hat / 1e6,
            "ratio_per_mtok": p_prime / c_hat * 1e6,
            "used_mtok": int(step["c_tok"]) / 1e6,
            "tokens_in": int(step["tokens_in"]),
            "tokens_out": int(step["tokens_out"]),
            "rc": None if pd.isna(step["obs_returncode"]) else int(step["obs_returncode"]),
            "obs_status": step["obs_status"],
            "error_type": optional(step["error_type"]),
            "test_result": optional(step["test_result"]),
            "is_write": bool(step["is_write"]),
            "format_error": bool(step["n_format_errors_before"] > 0),
            "timeout": step["obs_status"] == "timeout",
            "features": {name: None if pd.isna(row[name]) else float(row[name]) for name in FEATURE_LABELS},
            "contrib_share": self._contribution_shares(model_input),
            "rule_d_fires": decides and p_prime / c_hat < self.tau_d,
            "rule_b_fires": decides and p_prime <= self.tau_b,
            "over_budget": int(step["c_tok"]) >= self.budget_tokens,
            "thought": text["thought_text"],
            "action": text["action_text"],
            "obs": text["obs_head"] + ("\n…\n" if text["obs_truncated"] else "") + text["obs_tail"],
        }


def prefix_after_step(messages: list[dict], k: int) -> list[dict]:
    """The messages that exist right after step k: everything before the next model call."""
    seen = 0
    for i, message in enumerate(messages):
        if isinstance(message, dict) and is_step_message(message):
            seen += 1
            if seen > k:
                return messages[:i]
    return messages
