"""No feature may use anything that is only known after "today"."""
import numpy as np
import pandas as pd

from kanduwatch.features import build_features

DIVISION, TODAY = "RATNAPURA|RATNAPURA", pd.Timestamp("2026-10-22")


def features(t):
    days = slice(TODAY - pd.Timedelta(days=60), TODAY + pd.Timedelta(days=5))
    x = build_features(t["W"].loc[days], t["bulletin"].loc[days], t["rain"].loc[days], t["peak"].loc[days], t["fc"], t["fcp"], t["geo"], only=[DIVISION])
    return x[x.date == TODAY].drop(columns=["date", "district", "dsd"]).iloc[0].astype(float)


def test_the_future_changes_nothing(tables):
    changed = {k: v.copy() if hasattr(v, "copy") else v for k, v in tables.items()}
    for name in ("W", "rain", "peak"):
        changed[name].loc[TODAY + pd.Timedelta(days=1):] = 3
    np.testing.assert_allclose(features(tables), features(changed), equal_nan=True)


def test_today_does_matter(tables):
    changed = dict(tables, rain=tables["rain"].copy())
    changed["rain"].loc[TODAY] += 50
    assert features(changed)["rain_1d"] == features(tables)["rain_1d"] + 50
