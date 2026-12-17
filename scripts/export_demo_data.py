"""Export the public demo data from the research repository to web/public/data/.

Reads $CARAMEL_MAIN_DIR (read-only) and writes the JSON files described in
.agents/conventions/data-contract.md. Every number comes from the research outputs. Stop steps are recomputed from
the per-step predictions and must equal the recorded ones, otherwise the export fails.

Usage: uv run python scripts/export_demo_data.py
"""

from __future__ import annotations

import json
import os
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd
from dotenv import load_dotenv

REPO_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_OUT_DIR = REPO_ROOT / "web" / "public" / "data"

SCHEME = "P2"
RHO = 0.90
K_MIN = 3

X1_DIR = "results/x1_main/2026-11-24_x1"
R6_DIR = "results/x3_validity/2026-12-01_x3_r6"
MODELS_DIR = "artifacts/models/x1_main/2026-11-24_x1"
BASE_FEATURES = "artifacts/features/base.parquet"
RUNS_TABLE = "data/processed/runs.parquet"
STEPS_TABLE = "data/processed/steps.parquet"
GAINS_TABLE = "results/paper/table1b_gains.csv"
STOPPED_TABLE = "results/paper/table4a_stopped_groups.csv"

CURVE_CONFIGS = ["a", "b", "c", "d", "cost_only", "budget_token", "budget_step", "ocost", "ocost_only"]
TABLE_RULES = ["a", "b", "c", "d", "cost_only", "budget_token", "rule_based", "ocost"]
R6_RULES = ["b", "d", "cost_only"]
GAP_PAIRS = [("d", "b"), ("d", "cost_only")]
TARGETS = [0.90, 0.95]
R6_CALIBRATIONS = {"test_agent_10": "R6_10", "test_agent_25": "R6_25"}

# Headline key -> (pair, column) in GAINS_TABLE. "(ii)" is matched recall, "(iii)" is the area under the curve.
HEADLINES = {
    "d_minus_b_matched_090": ("d-b", "(ii) 0.90"),
    "d_minus_b_matched_095": ("d-b", "(ii) 0.95"),
    "d_minus_b_area": ("d-b", "(iii) AUSC"),
    "d_minus_cost_only_matched_090": ("d-cost_only", "(ii) 0.90"),
    "oracle_minus_d_matched_090": ("ocost-d", "(ii) 0.90"),
}

LIMITS = [
    "About half of the stopped runs would have succeeded.",
    "On a costly agent (DeepSeek V3.2) recall falls to 0.640 at a 0.90 target.",
    "CARAMeL stops expensive runs early. It does not detect deviant behaviour.",
    "One benchmark and one scaffold.",
]

FEATURE_LABELS = {
    "beh_n_edit": "file edits so far",
    "beh_n_test": "test commands so far",
    "beh_n_error": "commands with error",
    "beh_repeat_last10": "repeated commands in the last 10 steps",
    "beh_streak_no_write": "steps in a row without a file write",
    "cost_log_c_tok": "tokens used so far (log)",
    "cost_log_tokens_in": "input tokens of this step (log)",
}

THOUGHT_MAX = 200
ACTION_MAX = 160
OBS_MAX = 240
OBS_MAX_LINES = 3


@dataclass(frozen=True)
class Example:
    run_id: str
    case: str
    tag: str


EXAMPLES = [
    Example("gpt-5-mini::django__django-13158", "only_value_rule_stops", "ONLY THE VALUE RULE STOPS"),
    Example("glm-5-high::django__django-16256", "only_threshold_stops", "ONLY THE THRESHOLD STOPS"),
    Example("deepseek-3-2-high::django__django-13028", "good_run_cut", "A GOOD RUN CUT TOO EARLY"),
]


# --- configuration and output ---------------------------------------------------------------------------------


def load_config() -> Path:
    """Return the research repository root. Relative paths are resolved from this repository's root."""
    load_dotenv(REPO_ROOT / ".env")
    main_dir = (REPO_ROOT / os.environ.get("CARAMEL_MAIN_DIR", "../CARAMeL-main")).resolve()
    for rel in (X1_DIR, R6_DIR, MODELS_DIR, BASE_FEATURES, RUNS_TABLE, STEPS_TABLE, GAINS_TABLE, STOPPED_TABLE):
        if not (main_dir / rel).exists():
            raise SystemExit(f"Missing input: {main_dir / rel}. Check CARAMEL_MAIN_DIR in .env.")
    return main_dir


def make_meta(sources: list[str]) -> dict:
    return {
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "source": sources,
        "scheme": SCHEME,
    }


def write_json(out_dir: Path, rel: str, payload: dict, compact: bool = False) -> None:
    path = (out_dir / rel).resolve()
    if not path.is_relative_to(out_dir.resolve()):
        raise ValueError(f"Refusing to write outside {out_dir}: {path}")
    path.parent.mkdir(parents=True, exist_ok=True)
    style = {"separators": (",", ":")} if compact else {"indent": 2}
    text = json.dumps(payload, ensure_ascii=False, allow_nan=False, **style)
    path.write_text(text + "\n", encoding="utf-8", newline="\n")


def sig(value: float, digits: int = 6) -> float:
    """Round to significant digits. Six digits keep the display rounding and the stop steps unchanged."""
    return float(f"{float(value):.{digits}g}")


def pct(fraction: float) -> float:
    return sig(100 * fraction)


def none_if_nan(value):
    return None if pd.isna(value) else value


# --- snippet policy -------------------------------------------------------------------------------------------

_WRAPPER_TAG = re.compile(r"</?(?:returncode|output|output_head|output_tail|warning|elided_chars|exception)>")
_RETURNCODE = re.compile(r"<returncode>.*?</returncode>", re.DOTALL)
_TOO_LONG = "The output of your last command was too long."
_TEST_SUMMARY = re.compile(
    r"^(?:=+ .*\b(?:passed|failed|errors?|no tests ran)\b.*=+|Ran \d+ tests? in .*|OK(?: \(.*\))?|FAILED \(.*\))$"
)


def _cut(text: str, limit: int) -> str:
    """Cut at a word boundary. The result, including the ellipsis, never exceeds `limit` characters."""
    if len(text) <= limit:
        return text
    head = text[: limit - 1]
    if not text[limit - 1].isspace() and re.search(r"\s", head):
        head = head[: max(m.start() for m in re.finditer(r"\s", head))]
    return head.rstrip() + "…"


def _drop_patch_body(text: str) -> str:
    """Keep at most the first line of a git patch."""
    lines = text.splitlines()
    for i, line in enumerate(lines):
        if "diff --git " in line:
            return "\n".join(lines[: i + 1])
    return text


def make_snippet(field: str, text: str | None, redacted: bool = False, is_test: bool = False, tail: str = "") -> str:
    """Apply the public snippet policy. Every trajectory text in the export passes through this function.

    `tail` (the end of a long output) is only searched for the summary lines of a test command.
    """
    if redacted or not isinstance(text, str):
        return ""
    text = _drop_patch_body(text)
    if field == "thought":
        return _cut(" ".join(text.split()), THOUGHT_MAX)
    if field == "action":
        return _cut(" ".join(text.split()), ACTION_MAX)
    if field != "obs":
        raise KeyError(field)

    if _TOO_LONG in text:
        lines = [_TOO_LONG]
    else:
        body = _WRAPPER_TAG.sub("", _RETURNCODE.sub("", text))
        lines = [line.rstrip() for line in body.splitlines() if line.strip()]
    if is_test:
        both = _WRAPPER_TAG.sub("", f"{text}\n{tail if isinstance(tail, str) else ''}")
        summary = list(dict.fromkeys(s for s in map(str.strip, both.splitlines()) if _TEST_SUMMARY.match(s)))
        lines = summary or lines
    return _cut("\n".join(lines[:OBS_MAX_LINES]), OBS_MAX)


# --- summary --------------------------------------------------------------------------------------------------


def parse_interval(text: str) -> tuple[float, list[float]]:
    """Parse '4.6 [2.5, 6.7]' from a paper table."""
    match = re.fullmatch(r"(-?[\d.]+) \[(-?[\d.]+), (-?[\d.]+)\]", text.strip())
    if not match:
        raise ValueError(f"Not a value with a confidence interval: {text!r}")
    value, low, high = map(float, match.groups())
    return value, [low, high]


def export_summary(main_dir: Path) -> dict:
    runs = pd.read_parquet(main_dir / RUNS_TABLE, columns=["agent_id", "pool", "n_steps", "label"])
    runs = runs[runs["pool"] == "main"]

    metrics = pd.read_csv(main_dir / X1_DIR / "metrics.csv")
    is_n_runs = (metrics["scheme"] == SCHEME) & (metrics["config"] == "d") & (metrics["metric"] == "n_runs")
    n_evaluated = int(metrics.loc[is_n_runs & np.isclose(metrics["rho"], RHO), "value"].item())

    gains = pd.read_csv(main_dir / GAINS_TABLE)
    gains = gains[gains["scheme"] == SCHEME].set_index("pair")
    headline = {}
    for key, (pair, column) in HEADLINES.items():
        value, ci = parse_interval(gains.loc[pair, column])
        headline[key] = {"value_pp": value, "ci": ci}

    table = pd.read_csv(main_dir / STOPPED_TABLE)
    table = table[table["group"] == "failed, stopped"]
    stopped = {}
    for rule in ("d", "b"):
        row = table[table["rule"].str.startswith(f"({rule})")].iloc[0]
        stopped[f"median_stop_frac_{rule}"] = parse_interval(row["stop k / T"])[0]
        stopped[f"no_edit_frac_{rule}"] = float(row["no edit before stop"])

    return {
        "meta": make_meta([RUNS_TABLE, f"{X1_DIR}/metrics.csv", GAINS_TABLE, STOPPED_TABLE]),
        "dataset": {
            "agents": int(runs["agent_id"].nunique()),
            "runs": len(runs),
            "steps": int(runs["n_steps"].sum()),
            "resolved_pct": pct(runs["label"].astype(float).mean()),
            "runs_evaluated_p2": n_evaluated,
        },
        "headline": headline,
        "stopped": stopped,
        "limits": LIMITS,
    }


# --- curves ---------------------------------------------------------------------------------------------------


def export_curves(main_dir: Path) -> dict:
    curves = pd.read_parquet(main_dir / X1_DIR / "curves.parquet")
    curves = curves[curves["scheme"] == SCHEME]
    grid = np.linspace(0.80, 1.00, 41).round(3)
    out = {}
    for config in CURVE_CONFIGS:
        points = curves[curves["config"] == config]
        # Points run from the most aggressive threshold to the least. Keep the first one at each recall, as the
        # research code does for the area under the curve.
        recall, first = np.unique(points["recall"].to_numpy(), return_index=True)
        savings = np.interp(grid, recall, points["savings_tok"].to_numpy()[first])
        out[config] = [pct(s) for s in savings]
    return {
        "meta": make_meta([f"{X1_DIR}/curves.parquet"]),
        "recall_grid": grid.tolist(),
        "curves": out,
    }


# --- deployable results ---------------------------------------------------------------------------------------


def _x1_rows(metrics: pd.DataFrame, per_agent: pd.DataFrame) -> tuple[list[dict], list[dict]]:
    """Rows and gaps with thresholds calibrated on the other agents (X1)."""
    rows, gaps = [], []
    for target in TARGETS:
        at = metrics[np.isclose(metrics["rho"], target)].set_index(["config", "metric"])
        for rule in TABLE_RULES:
            savings = at.loc[(rule, "savings_tok_boot")]
            agents = per_agent[(per_agent["config"] == rule) & np.isclose(per_agent["rho"], target)]
            lowest = agents.loc[agents["recall"].idxmin()]
            rows.append({
                "target": target, "calibration": "other_agents", "rule": rule,
                "savings_pct": pct(savings["value"]), "savings_ci": [pct(savings["ci_low"]), pct(savings["ci_high"])],
                "recall": sig(at.loc[(rule, "recall"), "value"]),
                "lowest_agent": {"agent_id": lowest["agent_id"], "recall": sig(lowest["recall"])},
            })
        for a, b in GAP_PAIRS:
            gap = at.loc[(f"{a}-{b}", "gain_savings_tok")]
            gaps.append(_gap(target, "other_agents", a, b, gap))
    return rows, gaps


def _r6_rows(folder: Path, calibration: str) -> tuple[list[dict], list[dict]]:
    """Rows and gaps with thresholds recalibrated on a few runs of the test agent (R6)."""
    metrics = pd.read_csv(folder / "eval_metrics.csv")
    metrics = metrics[metrics["scheme"] == SCHEME]
    gains = pd.read_csv(folder / "eval_gains.csv")
    gains = gains[(gains["scheme"] == SCHEME) & (gains["metric"] == "calib")]
    rows, gaps = [], []
    for target in TARGETS:
        at = metrics[np.isclose(metrics["rho"], target)].set_index(["config", "metric"])
        for rule in R6_RULES:
            point, boot = at.loc[(rule, "calib")], at.loc[(rule, "calib_boot")]
            rows.append({
                "target": target, "calibration": calibration, "rule": rule,
                "savings_pct": pct(point["savings"]), "savings_ci": [pct(boot["ci_low"]), pct(boot["ci_high"])],
                "recall": sig(point["recall"]),
                "lowest_agent": {"agent_id": point["recall_min_agent_id"], "recall": sig(point["recall_min_agent"])},
            })
        for a, b in GAP_PAIRS:
            gap = gains[np.isclose(gains["rho"], target) & (gains["pair"] == f"{a}-{b}")].iloc[0]
            gaps.append(_gap(target, calibration, a, b, gap))
    return rows, gaps


def _gap(target: float, calibration: str, a: str, b: str, row: pd.Series) -> dict:
    return {"target": target, "calibration": calibration, "pair": [a, b], "value_pp": pct(row["value"]),
            "ci": [pct(row["ci_low"]), pct(row["ci_high"])]}


def export_deployable(main_dir: Path) -> dict:
    metrics = pd.read_csv(main_dir / X1_DIR / "metrics.csv")
    per_agent = pd.read_csv(main_dir / X1_DIR / "per_agent.csv")
    metrics, per_agent = metrics[metrics["scheme"] == SCHEME], per_agent[per_agent["scheme"] == SCHEME]

    rows, gaps = _x1_rows(metrics, per_agent)
    sources = [f"{X1_DIR}/metrics.csv", f"{X1_DIR}/per_agent.csv"]
    for calibration, folder in R6_CALIBRATIONS.items():
        more_rows, more_gaps = _r6_rows(main_dir / R6_DIR / folder, calibration)
        rows += more_rows
        gaps += more_gaps
        sources += [f"{R6_DIR}/{folder}/eval_metrics.csv", f"{R6_DIR}/{folder}/eval_gains.csv"]

    agents = per_agent[per_agent["config"].isin(TABLE_RULES)].sort_values(["rho", "config", "agent_id"])
    return {
        "meta": make_meta(sources),
        "targets": TARGETS,
        "calibrations": ["other_agents", *R6_CALIBRATIONS],
        "rows": rows,
        "gaps": gaps,
        "per_agent": [
            {"target": r.rho, "rule": r.config, "agent_id": r.agent_id, "recall": sig(r.recall),
             "savings_pct": pct(r.savings_tok)}
            for r in agents.itertuples()
        ],
    }


# --- example runs ---------------------------------------------------------------------------------------------


def first_stop(steps: pd.DataFrame, stops: pd.Series) -> int | None:
    """First step where a rule stops the run. Rules decide from K_MIN to the step before the last one."""
    can_decide = (steps["step"] >= K_MIN) & (steps["step"] < len(steps))
    hits = steps.loc[can_decide & stops, "step"]
    return int(hits.iloc[0]) if len(hits) else None


def contribution_shares(main_dir: Path, fold: str, frame: pd.DataFrame) -> pd.DataFrame:
    """Share of each feature group in the p' prediction per step, from absolute LightGBM contributions."""
    booster = lgb.Booster(model_file=str(main_dir / MODELS_DIR / fold / "success_stack.txt"))
    x = frame.assign(stack_c_hat=np.log1p(frame["c_hat"]))[booster.feature_name()].copy()
    categorical = [c for c in x.columns if not pd.api.types.is_numeric_dtype(x[c])]
    for column, categories in zip(categorical, booster.pandas_categorical, strict=True):
        values = x[column].astype(str)
        # The fold merges error types that are rare in its training data into "rare".
        values = values.where(values.isin(categories), "rare")
        if not values.isin(categories).all():
            raise ValueError(f"Unknown category in {column} for {fold}")
        x[column] = pd.Categorical(values, categories=categories)

    # Proves that the model inputs were rebuilt correctly.
    np.testing.assert_allclose(booster.predict(x), frame["p_stack"], rtol=0, atol=1e-9)

    contributions = np.abs(booster.predict(x, pred_contrib=True)[:, :-1])
    group = np.array(["c_hat" if c == "stack_c_hat" else c.split("_", 1)[0] for c in x.columns])
    total = contributions.sum(axis=1)
    return pd.DataFrame({
        name: contributions[:, group == key].sum(axis=1) / total
        for name, key in (("behaviour", "beh"), ("cost", "cost"), ("c_hat", "c_hat"))
    })


def load_run_frame(main_dir: Path, run_id: str, agent_id: str, fold: str) -> pd.DataFrame:
    """One row per step: test-fold predictions, log facts, snippet sources and model features."""
    by_run = [("run_id", "==", run_id)]
    preds = pd.read_parquet(main_dir / X1_DIR / "preds" / f"{fold}.parquet", filters=[*by_run, ("role", "==", "test")],
                            columns=["step", "p", "p_stack", "c_hat", "beh_flag_loop", "beh_flag_error_streak",
                                     "beh_flag_no_progress", "C_tok", "c_tok", "label", "T"])
    log = pd.read_parquet(main_dir / STEPS_TABLE, filters=by_run,
                          columns=["step", "action_category", "is_write", "obs_status", "obs_returncode",
                                   "n_format_errors_before", "error_type", "test_result", "tokens_in", "tokens_out"])
    text = pd.read_parquet(main_dir / f"data/processed/step_text/agent_id={agent_id}/part.parquet", filters=by_run,
                           columns=["step", "thought_text", "action_text", "obs_head", "obs_tail", "redacted"])
    base = pd.read_parquet(main_dir / BASE_FEATURES, filters=by_run)
    base = base.drop(columns=["run_id", "agent_id", "instance_id", *preds.columns.intersection(base.columns).drop("step")])
    frame = preds.sort_values("step", ignore_index=True)
    for table in (log, text, base):
        frame = frame.merge(table, on="step", how="left", validate="1:1")
    if frame["step"].tolist() != list(range(1, int(frame["T"].iloc[0]) + 1)):
        raise ValueError(f"Steps of {run_id} are not complete")
    return frame


def _decision(step: int, stop: int | None) -> str:
    if step < K_MIN:
        return "n/a"
    if stop is None or step < stop:
        return "continue"
    return "stop" if step == stop else "stopped"


def _step_record(row, shares, stop_d: int | None, stop_b: int | None) -> dict:
    is_test = row.action_category == "test"
    p_prime, c_hat_mtok = row.p_stack, row.c_hat / 1e6
    return {
        "k": int(row.step),
        "p": sig(row.p), "p_prime": sig(p_prime), "c_hat_mtok": sig(c_hat_mtok),
        "ratio_per_mtok": sig(p_prime / c_hat_mtok),
        "used_mtok": sig(row.c_tok / 1e6, 9), "remaining_true_mtok": sig(row.C_tok / 1e6, 9),
        "tokens_in": int(row.tokens_in), "tokens_out": int(row.tokens_out),
        "rc": None if pd.isna(row.obs_returncode) else int(row.obs_returncode),
        "obs_status": row.obs_status,
        "error_type": none_if_nan(row.error_type), "test_result": none_if_nan(row.test_result),
        "is_write": bool(row.is_write), "format_error": bool(row.n_format_errors_before > 0),
        "timeout": row.obs_status == "timeout",
        "flags": {"loop": int(row.beh_flag_loop), "error_streak": int(row.beh_flag_error_streak),
                  "no_progress": int(row.beh_flag_no_progress)},
        "features": {f: None if pd.isna(getattr(row, f)) else sig(getattr(row, f)) for f in FEATURE_LABELS},
        "contrib_share": {"behaviour": sig(shares.behaviour), "cost": sig(shares.cost), "c_hat": sig(shares.c_hat)},
        "decision_d": _decision(row.step, stop_d), "decision_b": _decision(row.step, stop_b),
        "thought": make_snippet("thought", row.thought_text, row.redacted),
        "action": make_snippet("action", row.action_text, row.redacted),
        "obs": make_snippet("obs", row.obs_head, row.redacted, is_test=is_test, tail=row.obs_tail),
    }


def export_run(main_dir: Path, example: Example, outcomes: pd.DataFrame) -> dict:
    run_id = example.run_id
    agent_id, instance_id = run_id.split("::")
    outcome = outcomes[outcomes["run_id"] == run_id].set_index("config")
    fold_id = outcome.loc["d", "fold_id"]
    fold = fold_id.replace(":", "__")
    frame = load_run_frame(main_dir, run_id, agent_id, fold)

    # Rule (b) is stored as "stop when 1 - p' >= theta", so its threshold on p' is 1 - theta.
    # The token budget is stored with a minus sign.
    tau_d = outcome.loc["d", "theta"]
    tau_b = 1 - outcome.loc["b", "theta"]
    budget = -outcome.loc["budget_token", "theta"]

    stop_d = first_stop(frame, frame["p_stack"] / frame["c_hat"] < tau_d)
    stop_b = first_stop(frame, frame["p_stack"] <= tau_b)
    for rule, stop in (("d", stop_d), ("b", stop_b)):
        recorded = none_if_nan(outcome.loc[rule, "stop_step"])
        if stop != recorded:
            raise ValueError(f"{run_id}, rule {rule}: recomputed stop step {stop}, recorded {recorded}")

    shares = contribution_shares(main_dir, fold, frame)
    run = pd.read_parquet(main_dir / RUNS_TABLE, filters=[("run_id", "==", run_id)], columns=["exit_status"]).iloc[0]
    total = float(outcome.loc["d", "U_tok"])
    after_stop_d = total - float(outcome.loc["d", "cost_tok"])
    return {
        "meta": make_meta([f"{X1_DIR}/outcomes.parquet", f"{X1_DIR}/preds/{fold}.parquet", STEPS_TABLE,
                           f"data/processed/step_text/agent_id={agent_id}/part.parquet", BASE_FEATURES,
                           f"{MODELS_DIR}/{fold}/success_stack.txt"]),
        "run": {
            "run_id": run_id, "agent_id": agent_id, "instance_id": instance_id, "fold_id": fold_id,
            "T": len(frame), "label": int(frame["label"].iloc[0]), "exit_status": run["exit_status"],
            "rho": RHO, "k_min": K_MIN,
            "tau_d_per_mtok": sig(tau_d * 1e6), "tau_b": sig(tau_b),
            "stop_step_d": stop_d, "stop_step_b": stop_b,
            "total_tokens_mtok": sig(total / 1e6, 9), "tokens_after_stop_d_mtok": sig(after_stop_d / 1e6, 9),
            "budget_token_mtok": sig(budget / 1e6),
        },
        "feature_labels": FEATURE_LABELS,
        "steps": [_step_record(row, share, stop_d, stop_b)
                  for row, share in zip(frame.itertuples(), shares.itertuples(), strict=True)],
    }


def export_runs(main_dir: Path) -> list[tuple[Example, dict]]:
    outcomes = pd.read_parquet(main_dir / X1_DIR / "outcomes.parquet",
                               filters=[("scheme", "==", SCHEME), ("run_id", "in", [e.run_id for e in EXAMPLES])])
    outcomes = outcomes[np.isclose(outcomes["rho"], RHO)]
    return [(example, export_run(main_dir, example, outcomes)) for example in EXAMPLES]


def write_index(out_dir: Path, runs: list[tuple[Example, dict]]) -> None:
    entries = []
    for example, payload in runs:
        run = payload["run"]
        slug = example.run_id.replace("::", "__")
        entries.append({"id": slug, "case": example.case, "tag": example.tag, "agent_id": run["agent_id"],
                        "instance_id": run["instance_id"], "T": run["T"], "file": f"runs/{slug}.json"})
        write_json(out_dir, f"runs/{slug}.json", payload, compact=True)
    write_json(out_dir, "runs/index.json", {"meta": make_meta([f"{X1_DIR}/outcomes.parquet"]), "runs": entries})


def main(out_dir: Path = DEFAULT_OUT_DIR) -> None:
    main_dir = load_config()
    write_json(out_dir, "summary.json", export_summary(main_dir))
    write_json(out_dir, "curves.json", export_curves(main_dir))
    write_json(out_dir, "deployable.json", export_deployable(main_dir))
    write_index(out_dir, export_runs(main_dir))

    files = sorted(out_dir.rglob("*.json"))
    for path in files:
        print(f"{path.stat().st_size / 1024:8.1f} KB  {path.relative_to(out_dir).as_posix()}")
    print(f"{sum(p.stat().st_size for p in files) / 1024:8.1f} KB  total")


if __name__ == "__main__":
    main()
