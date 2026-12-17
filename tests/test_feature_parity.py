"""The live monitor must give the numbers of the research pipeline.

Recorded trajectories are replayed one step at a time. After each step the monitor sees only the messages so far. Its
features, ĉ and p' must equal base.parquet and the stored predictions.
"""

import json

import numpy as np
import pandas as pd
import pytest

from backend.config import AUDIT_DIR, K_MIN, MAIN_DIR
from backend.monitor import Monitor, prefix_after_step

RAW = AUDIT_DIR / "data/raw/bash-only"
X1 = MAIN_DIR / "results/x1_main/2026-11-24_x1"
KEYS = ["run_id", "agent_id", "instance_id"]

# The three demo tasks with the agent whose fold the live mode uses, plus the other two message formats.
CASES = [
    ("gemini-3-flash-high", "django__django-10973"),
    ("gemini-3-flash-high", "pytest-dev__pytest-7205"),
    ("gemini-3-flash-high", "pytest-dev__pytest-7490"),
    ("gpt-5-mini", "django__django-13158"),
    ("glm-5-high", "pytest-dev__pytest-7490"),
]

pytestmark = pytest.mark.skipif(not RAW.is_dir(), reason="recorded trajectories are not available")


def load_messages(agent: str, task: str) -> list[dict]:
    (entry,) = RAW.glob(f"*_mini-v2.0.0_{agent}")
    return json.loads((entry / "trajs" / task / f"{task}.traj.json").read_text(encoding="utf-8"))["messages"]


@pytest.mark.parametrize(("agent", "task"), CASES)
def test_step_by_step_replay_equals_the_research_pipeline(agent, task):
    run = [("run_id", "==", f"{agent}::{task}")]
    fold = f"P1__{agent}"
    expected = pd.read_parquet(MAIN_DIR / "artifacts/features/base.parquet", filters=run).sort_values("step")
    stored = pd.read_parquet(X1 / f"preds/{fold}.parquet", filters=[*run, ("role", "==", "test")]).sort_values("step")
    messages = load_messages(agent, task)
    monitor = Monitor(fold)

    features, scores = [], []
    for k in expected["step"]:
        prefix = prefix_after_step(messages, k)
        features.append(monitor.features(prefix)[1].iloc[[-1]])
        scores.append(monitor.score(prefix)[0].iloc[-1][["step", "c_hat", "p_prime", "c_tok"]])

    actual = pd.concat([f.astype({c: object for c in f.select_dtypes("category")}) for f in features])
    columns = [c for c in expected.columns if c not in KEYS]
    assert set(monitor.model_features) <= set(columns)
    for column in columns:
        if isinstance(expected[column].dtype, pd.CategoricalDtype) or expected[column].dtype == object:
            assert actual[column].astype(str).tolist() == expected[column].astype(str).tolist(), column
        else:
            np.testing.assert_allclose(
                actual[column].astype(float), expected[column].astype(float), rtol=0, atol=1e-6, err_msg=column
            )

    scores = pd.DataFrame(scores).astype(float)
    np.testing.assert_array_equal(scores["c_tok"], stored["c_tok"])
    np.testing.assert_allclose(scores["p_prime"], stored["p_stack"], rtol=0, atol=1e-6)
    np.testing.assert_allclose(scores["c_hat"], stored["c_hat"], rtol=1e-9, atol=1e-6)


@pytest.mark.parametrize(("agent", "task"), CASES)
def test_rules_fire_first_at_the_recorded_stop_step(agent, task):
    outcomes = pd.read_parquet(
        X1 / "outcomes.parquet",
        filters=[("run_id", "==", f"{agent}::{task}"), ("scheme", "==", "P1"), ("config", "in", ["b", "d"])],
    )
    recorded = outcomes[np.isclose(outcomes["rho"], 0.9)].set_index("config")
    messages = load_messages(agent, task)
    monitor = Monitor(f"P1__{agent}")

    last = int(recorded.loc["d", "T"])
    results = [monitor.evaluate(prefix_after_step(messages, k), finished=k == last) for k in range(1, last + 1)]
    for rule in ("b", "d"):
        first = next((r["k"] for r in results if r[f"rule_{rule}_fires"]), None)
        expected = int(recorded.loc[rule, "stop_step"]) if recorded.loc[rule, "stopped"] else None
        assert first == expected, rule
    assert not any(r["rule_d_fires"] or r["rule_b_fires"] for r in results[: K_MIN - 1])
    assert all(abs(sum(r["contrib_share"].values()) - 1) < 1e-9 for r in results)
