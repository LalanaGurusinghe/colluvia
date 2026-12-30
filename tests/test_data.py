"""The published dataset."""
import pandas as pd

from kanduwatch.common import DATA, load_panel


def test_counts_match_the_news():
    """Ada Derana reported 26 Amber and 41 Yellow divisions on 15 May 2026."""
    reports, warnings = pd.read_csv(DATA / "landslide_reports.csv"), pd.read_csv(DATA / "landslide_warnings_long.csv")
    last = reports[(reports.date == "2026-05-15") & (reports.status == "ok")].sort_values("time").file.iloc[-1]
    assert warnings[warnings.file == last].level.value_counts().to_dict() == {1: 41, 2: 26}


def test_model_table():
    x, features = load_panel()
    assert len(features) == 31
    assert not x.duplicated(["date", "district", "dsd"]).any()
    assert x.groupby(["district", "dsd"]).ngroups == 108
    assert set(x.level_tomorrow) == {0, 1, 2, 3}
