"""Checks on the exported demo data in web/public/data/ and on the export script.

Tests that need the research repository are skipped when it is not available (for example in CI).
"""

import json
import os
import re
from pathlib import Path

import pandas as pd
import pytest

from scripts import export_demo_data as export

DATA = export.DEFAULT_OUT_DIR
RUN_FILES = sorted(p for p in (DATA / "runs").glob("*.json") if p.name != "index.json")


def load(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def main_dir() -> Path:
    try:
        return export.load_config()
    except SystemExit as error:
        pytest.skip(str(error))


@pytest.fixture(params=RUN_FILES, ids=lambda p: p.stem)
def run_file(request) -> dict:
    return load(request.param)


# --- schema ---------------------------------------------------------------------------------------------------


def test_expected_files_and_meta():
    files = {p.relative_to(DATA).as_posix() for p in DATA.rglob("*") if p.is_file()}
    index = load(DATA / "runs/index.json")
    assert files == {"summary.json", "curves.json", "deployable.json", "runs/index.json"} | {
        r["file"] for r in index["runs"]
    }
    for name in files:
        meta = load(DATA / name)["meta"]
        assert set(meta) == {"generated_at", "source", "scheme"}
        assert meta["scheme"] == "P2"
        assert meta["source"] and all(not Path(s).is_absolute() for s in meta["source"])


def test_size_budget():
    sizes = {p: p.stat().st_size for p in DATA.rglob("*") if p.is_file()}
    assert sum(sizes.values()) < 5_000_000
    assert all(sizes[p] < 400_000 for p in RUN_FILES)


def test_index_schema():
    index = load(DATA / "runs/index.json")
    assert 1 <= len(index["runs"]) <= 5
    for entry in index["runs"]:
        assert set(entry) == {"id", "case", "tag", "agent_id", "instance_id", "T", "file"}
        assert entry["case"] in {
            "only_value_rule_stops", "only_threshold_stops", "good_run_cut", "neither_stops", "both_stop",
        }
        assert load(DATA / entry["file"])["run"]["T"] == entry["T"]


STEP_TYPES = {
    "k": int, "p": float, "p_prime": float, "c_hat_mtok": float, "ratio_per_mtok": float,
    "used_mtok": float, "remaining_true_mtok": float, "tokens_in": int, "tokens_out": int,
    "rc": (int, type(None)), "obs_status": str, "error_type": (str, type(None)), "test_result": (str, type(None)),
    "is_write": bool, "format_error": bool, "timeout": bool, "flags": dict, "features": dict, "contrib_share": dict,
    "decision_d": str, "decision_b": str, "thought": str, "action": str, "obs": str,
}


def test_run_schema(run_file):
    assert set(run_file) == {"meta", "run", "feature_labels", "steps"}
    run, steps = run_file["run"], run_file["steps"]
    assert set(run) == {
        "run_id", "agent_id", "instance_id", "fold_id", "T", "label", "exit_status", "rho", "k_min",
        "tau_d_per_mtok", "tau_b", "stop_step_d", "stop_step_b", "total_tokens_mtok", "tokens_after_stop_d_mtok",
        "budget_token_mtok",
    }
    assert [s["k"] for s in steps] == list(range(1, run["T"] + 1))
    for step in steps:
        assert set(step) == set(STEP_TYPES)
        for key, kind in STEP_TYPES.items():
            assert isinstance(step[key], kind), (step["k"], key)
        assert set(step["features"]) == set(run_file["feature_labels"])
        assert sum(step["contrib_share"].values()) == pytest.approx(1, abs=1e-4)


# --- numbers --------------------------------------------------------------------------------------------------


def test_summary_matches_project_numbers():
    summary = load(DATA / "summary.json")
    dataset = summary["dataset"]
    assert (dataset["agents"], dataset["runs"], dataset["steps"]) == (12, 6000, 305972)
    assert round(dataset["resolved_pct"], 1) == 71.3
    assert dataset["runs_evaluated_p2"] == 5983
    assert summary["headline"] == {
        "d_minus_b_matched_090": {"value_pp": 4.6, "ci": [2.5, 6.7]},
        "d_minus_b_matched_095": {"value_pp": 3.1, "ci": [1.1, 5.0]},
        "d_minus_b_area": {"value_pp": 4.1, "ci": [2.5, 5.8]},
        "d_minus_cost_only_matched_090": {"value_pp": 1.5, "ci": [0.4, 2.3]},
        "oracle_minus_d_matched_090": {"value_pp": 20.5, "ci": [18.2, 23.3]},
    }
    assert summary["stopped"] == {
        "median_stop_frac_d": 0.34, "median_stop_frac_b": 0.65, "no_edit_frac_d": 0.55, "no_edit_frac_b": 0.19,
    }
    assert len(summary["limits"]) == 4


def test_curves():
    data = load(DATA / "curves.json")
    grid = data["recall_grid"]
    assert (grid[0], grid[-1], len(grid)) == (0.8, 1.0, 41)
    assert set(data["curves"]) == set(export.CURVE_CONFIGS)
    for curve in data["curves"].values():
        assert len(curve) == len(grid)
        assert all(a >= b for a, b in zip(curve, curve[1:]))
    at_090 = grid.index(0.9)
    assert data["curves"]["d"][at_090] == pytest.approx(23.6, abs=0.1)
    assert data["curves"]["b"][at_090] == pytest.approx(19.0, abs=0.1)


# (target, calibration, rule): savings, CI, recall, lowest recall, lowest agent. Copied from project.md.
DEPLOYABLE = {
    (0.90, "other_agents", "a"): (18.8, [16.6, 21.2], 0.905, 0.757, None),
    (0.90, "other_agents", "b"): (18.3, [16.1, 20.6], 0.909, 0.746, "deepseek-3-2-high"),
    (0.90, "other_agents", "c"): (27.8, [25.2, 30.4], 0.881, 0.631, None),
    (0.90, "other_agents", "d"): (27.9, [25.3, 30.6], 0.881, 0.640, "deepseek-3-2-high"),
    (0.90, "other_agents", "cost_only"): (24.1, [21.7, 26.7], 0.896, 0.683, None),
    (0.90, "other_agents", "budget_token"): (21.6, [19.5, 23.8], 0.879, 0.591, None),
    (0.90, "other_agents", "rule_based"): (86.4, [85.4, 87.4], 0.207, 0.040, None),
    (0.90, "other_agents", "ocost"): (49.5, [46.3, 52.6], 0.875, 0.574, None),
    (0.90, "test_agent_10", "b"): (19.0, None, 0.871, 0.783, "gpt-5-mini"),
    (0.90, "test_agent_10", "d"): (28.2, None, 0.842, 0.712, "glm-5-high"),
    (0.90, "test_agent_25", "b"): (16.7, None, 0.899, 0.868, "claude-4-5-sonnet-high"),
    (0.90, "test_agent_25", "d"): (24.4, None, 0.886, 0.808, "glm-5-high"),
    (0.95, "other_agents", "b"): (10.4, None, 0.956, 0.889, "deepseek-3-2-high"),
    (0.95, "other_agents", "d"): (17.7, None, 0.940, 0.791, "deepseek-3-2-high"),
    (0.95, "test_agent_25", "b"): (9.8, None, 0.951, 0.916, "claude-4-5-sonnet-high"),
    (0.95, "test_agent_25", "d"): (11.3, None, 0.951, 0.901, "kimi-k2-5-high"),
}
GAPS = {
    (0.90, "other_agents"): (9.6, [7.4, 11.7]),
    (0.90, "test_agent_10"): (9.1, [6.9, 11.1]),
    (0.90, "test_agent_25"): (7.6, [5.6, 9.7]),
    (0.95, "other_agents"): (7.2, [5.3, 9.1]),
    (0.95, "test_agent_25"): (1.5, [-0.2, 3.2]),
}


def test_deployable_matches_project_tables():
    data = load(DATA / "deployable.json")
    rows = {(r["target"], r["calibration"], r["rule"]): r for r in data["rows"]}
    for key, (savings, ci, recall, lowest, agent) in DEPLOYABLE.items():
        row = rows[key]
        assert round(row["savings_pct"], 1) == savings, key
        assert ci is None or [round(x, 1) for x in row["savings_ci"]] == ci, key
        assert round(row["recall"], 3) == recall, key
        assert round(row["lowest_agent"]["recall"], 3) == lowest, key
        assert agent is None or row["lowest_agent"]["agent_id"] == agent, key
    gaps = {(g["target"], g["calibration"]): g for g in data["gaps"] if g["pair"] == ["d", "b"]}
    for key, (value, ci) in GAPS.items():
        assert round(gaps[key]["value_pp"], 1) == value, key
        assert [round(x, 1) for x in gaps[key]["ci"]] == ci, key
    assert len(data["per_agent"]) == 12 * len(export.TABLE_RULES) * len(export.TARGETS)


# --- stop steps -----------------------------------------------------------------------------------------------


def test_exported_values_reproduce_the_stop_steps(run_file):
    """The web app applies the rules to the rounded values, so these must give the same stop steps."""
    run, steps = run_file["run"], run_file["steps"]
    stops = {
        "d": lambda s: s["ratio_per_mtok"] < run["tau_d_per_mtok"],
        "b": lambda s: s["p_prime"] < run["tau_b"],
    }
    for rule, should_stop in stops.items():
        hits = [s["k"] for s in steps if run["k_min"] <= s["k"] and should_stop(s)]
        stop = run[f"stop_step_{rule}"]
        assert (hits[0] if hits else None) == stop
        for s in steps:
            if s["k"] < run["k_min"]:
                expected = "n/a"
            elif stop is None or s["k"] < stop:
                expected = "continue"
            else:
                expected = "stop" if s["k"] == stop else "stopped"
            assert s[f"decision_{rule}"] == expected


def test_stop_steps_equal_recorded_outcomes(run_file, main_dir):
    run = run_file["run"]
    outcomes = pd.read_parquet(
        main_dir / export.X1_DIR / "outcomes.parquet",
        filters=[("run_id", "==", run["run_id"]), ("scheme", "==", "P2"), ("rho", "==", 0.9)],
    ).set_index("config")
    for rule in ("d", "b"):
        recorded = outcomes.loc[rule, "stop_step"]
        assert run[f"stop_step_{rule}"] == (None if pd.isna(recorded) else recorded)


def test_verified_examples():
    runs = {r["run"]["run_id"]: r["run"] for r in map(load, RUN_FILES)}
    stops = {k: (r["T"], r["label"], r["stop_step_d"], r["stop_step_b"]) for k, r in runs.items()}
    assert stops == {
        "gpt-5-mini::django__django-13158": (29, 0, 19, None),
        "glm-5-high::django__django-16256": (110, 0, None, 87),
        "deepseek-3-2-high::django__django-13028": (63, 1, 26, None),
    }


# --- snippet policy -------------------------------------------------------------------------------------------


def test_exported_snippets_follow_the_policy(run_file):
    for step in run_file["steps"]:
        assert len(step["thought"]) <= 200
        assert len(step["action"]) <= 160 and "\n" not in step["action"]
        assert len(step["obs"]) <= 240 and step["obs"].count("\n") <= 2
        for field in ("thought", "action", "obs"):
            assert "\n@@ " not in step[field]
            assert not re.search(r"diff --git .*\n", step[field])
            assert not re.search(r"[\w.+-]+@[\w-]+\.\w+", step[field]), "email address"


def test_snippet_cut_at_word_boundary():
    out = export.make_snippet("thought", "word " * 100)
    assert len(out) <= 200 and out.endswith("word…")
    assert len(export.make_snippet("action", "x" * 500)) == 160
    assert export.make_snippet("action", "a\nb\n  c") == "a b c"


def test_snippet_redacted_or_missing():
    assert export.make_snippet("obs", "secret", redacted=True) == ""
    assert export.make_snippet("thought", None) == ""


def test_snippet_observation():
    text = "<returncode>0</returncode>\n<output>\n\none\ntwo\n\nthree\nfour\n</output>"
    assert export.make_snippet("obs", text) == "one\ntwo\nthree"


def test_snippet_test_summary_from_tail():
    out = export.make_snippet("obs", "<output_head>\nsetup\n", is_test=True, tail="x\nRan 5 tests in 0.1s\n\nOK\n")
    assert out == "Ran 5 tests in 0.1s\nOK"


def test_snippet_keeps_only_first_patch_line():
    patch = "diff --git a/x.py b/x.py\n--- a/x.py\n+++ b/x.py\n@@ -1 +1 @@\n-a\n+b"
    for field in ("thought", "action", "obs"):
        assert export.make_snippet(field, patch) == "diff --git a/x.py b/x.py"


# --- side effects ---------------------------------------------------------------------------------------------


def snapshot(root: Path, skip=(".git", ".venv")) -> dict[str, tuple[int, int]]:
    out = {}
    for folder, names, files in os.walk(root):
        names[:] = [n for n in names if n not in skip]
        for name in files:
            stat = os.stat(os.path.join(folder, name))
            out[os.path.join(folder, name)] = (stat.st_size, stat.st_mtime_ns)
    return out


def test_export_is_reproducible_and_has_no_side_effects(main_dir, tmp_path):
    audit_dir = (export.REPO_ROOT / os.environ.get("CARAMEL_AUDIT_DIR", "../CARAMeL-data-audit")).resolve()
    skip = (".git", ".venv", "node_modules", "__pycache__", ".pytest_cache")
    siblings = [d for d in (main_dir, audit_dir) if d.exists()]
    before = [snapshot(d) for d in siblings], snapshot(export.REPO_ROOT, skip)

    out = tmp_path / "data"
    export.main(out)

    assert ([snapshot(d) for d in siblings], snapshot(export.REPO_ROOT, skip)) == before
    new, committed = (
        {p.relative_to(d).as_posix(): load(p) for p in d.rglob("*.json")} for d in (out, DATA)
    )
    for files in (new, committed):
        for payload in files.values():
            payload["meta"].pop("generated_at")
    assert new == committed


def test_write_json_refuses_paths_outside_the_output_folder(tmp_path):
    with pytest.raises(ValueError):
        export.write_json(tmp_path / "data", "../outside.json", {})
