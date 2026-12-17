import lightgbm


def test_lightgbm_matches_research_repo():
    assert lightgbm.__version__.startswith("4.7.")
