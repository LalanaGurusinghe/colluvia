"""Load the day-by-division tables (warnings, rain, forecasts) that the features are built from."""
import pandas as pd

from kanduwatch.common import DATA

MIN_BULLETINS = 20


def warning_table(reports, warnings, keep, days):
    """Last readable bulletin of each day; a day without a bulletin means no warning in force."""
    last = reports[reports.status == "ok"].sort_values(["date", "time"]).groupby("date").file.last()
    w = warnings[warnings.file.isin(last)].assign(date=lambda t: pd.to_datetime(t.date)).pivot_table(
        index="date", columns="id", values="level", aggfunc="max")
    w = w.reindex(index=days, columns=keep).fillna(0).astype(int)
    return w, pd.Series(days.strftime("%Y-%m-%d").isin(last.index).astype(int), index=days)


def load_tables(start="2020-01-01", end="2026-12-27"):
    reports = pd.read_csv(DATA / "landslide_reports.csv")
    warnings = pd.read_csv(DATA / "landslide_warnings_long.csv")
    geo = pd.read_csv(DATA / "ds_divisions_full.csv").drop_duplicates(["district", "dsd"])
    rain = pd.read_csv(DATA / "rainfall_daily.csv.gz", parse_dates=["date"])
    for t in (warnings, geo, rain):
        t["id"] = t.district + "|" + t.dsd
    n = warnings[warnings.date < "2025-01-01"].groupby("id").date.nunique()   # chosen on training years only
    keep = sorted(n[n >= MIN_BULLETINS].index)
    W, bulletin = warning_table(reports, warnings, keep, pd.date_range(start, end))
    tabs = {v: rain.pivot(index="date", columns="id", values=v)[keep]
            for v in ("rain_mm", "rain_max_hour_mm", "fc_rain_mm", "fc_max_hour_mm")}
    return dict(W=W, bulletin=bulletin, rain=tabs["rain_mm"], peak=tabs["rain_max_hour_mm"], fc=tabs["fc_rain_mm"],
                fcp=tabs["fc_max_hour_mm"], geo=geo.set_index("id"), keep=keep)
