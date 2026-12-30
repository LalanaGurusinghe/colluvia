"""Step 5. One row per DS division per day: warning history, rain so far, tomorrow's forecast rain, tomorrow's level (target).

Every feature is known at the end of "today". The forecast columns hold what was forecast a day ahead, not what later fell.
"""
from pathlib import Path
import numpy as np
import pandas as pd

P = Path(__file__).resolve().parents[1] / "data" / "processed"
START, END, MIN_BULLETINS = "2020-01-01", "2026-12-27", 20
R = pd.read_csv(P / "landslide_reports.csv")
L = pd.read_csv(P / "landslide_warnings_long.csv")
D = pd.read_csv(P / "ds_divisions_full.csv").drop_duplicates(["district", "dsd"])
W0 = pd.read_csv(P / "rainfall_daily.csv.gz", parse_dates=["date"])
for t in (L, D, W0):
    t["id"] = t.district + "|" + t.dsd

# warnings: keep the last readable bulletin of each day; a day without a bulletin means no warning in force
last = R[R.status == "ok"].sort_values(["date", "time"]).groupby("date").file.last()
days = pd.date_range(START, END)
n = L[L.date < "2025-01-01"].groupby("id").date.nunique()          # divisions chosen on training years only
keep = sorted(n[n >= MIN_BULLETINS].index)
W = L[L.file.isin(last)].assign(date=lambda t: pd.to_datetime(t.date)).pivot_table(
    index="date", columns="id", values="level", aggfunc="max").reindex(index=days, columns=keep).fillna(0).astype(int)
bulletin = pd.Series(days.strftime("%Y-%m-%d").isin(last.index).astype(int), index=days)

rain, peak, fc, fcp = (W0.pivot(index="date", columns="id", values=v)[keep]
                       for v in ("rain_mm", "rain_max_hour_mm", "fc_rain_mm", "fc_max_hour_mm"))
wet = rain.fillna(0).ewm(alpha=0.15, adjust=False).mean() / 0.15   # antecedent rain index: old rain fades by 15% a day
geo, dist = D.set_index("id"), pd.Series({c: c.split("|")[0] for c in keep})
doy = 2 * np.pi * days.dayofyear / 365.25
out = []
for c in keep:
    w, r = W[c], rain[c]
    same = [x for x in keep if dist[x] == dist[c]]
    others = [x for x in same if x != c]
    f = pd.DataFrame(index=days)
    f["level_today"] = w
    for k in (1, 2, 3):
        f[f"level_lag{k}"] = w.shift(k)
    f["warn_days_7"], f["warn_days_30"] = (w > 0).rolling(7).sum(), (w > 0).rolling(30).sum()
    f["max_level_7"] = w.rolling(7).max()
    on = (w > 0).astype(int)
    f["days_in_warning"] = on.groupby((on == 0).cumsum()).cumsum()
    f["district_mean_level"] = W[others].mean(axis=1) if others else 0.0
    f["national_mean_level"] = W.mean(axis=1)
    f["national_change"] = f.national_mean_level.diff()
    f["bulletin_today"] = bulletin
    for k in (1, 2, 3, 7, 15, 30):
        f[f"rain_{k}d"] = r.rolling(k).sum().reindex(days)
    f["rain_yesterday"] = r.shift(1).reindex(days)
    f["rain_max_hour"] = peak[c].reindex(days)
    f["wetness"] = wet[c].reindex(days)
    f["district_rain"] = rain[same].mean(axis=1).reindex(days)
    f["national_rain"] = rain.mean(axis=1).reindex(days)
    f["fc_rain_tomorrow"] = fc[c].shift(-1).reindex(days)          # forecast issued today for tomorrow
    f["fc_max_hour_tomorrow"] = fcp[c].shift(-1).reindex(days)
    f["fc_district_rain"] = fc[same].mean(axis=1).shift(-1).reindex(days)
    f["fc_national_rain"] = fc.mean(axis=1).shift(-1).reindex(days)
    f["doy_sin"], f["doy_cos"] = np.sin(doy), np.cos(doy)
    f["lat"], f["lon"] = geo.lat[c], geo.lon[c]
    f["level_tomorrow"] = w.shift(-1)
    f.insert(0, "dsd", geo.dsd[c]); f.insert(0, "district", dist[c])
    out.append(f.rename_axis("date").reset_index())
X = pd.concat(out)
X = X.dropna(subset=[c for c in X.columns if not c.startswith("fc_")])   # forecasts are blank before 2024
X["level_tomorrow"] = X.level_tomorrow.astype(int)
X.round(4).to_csv(P / "landslide_panel.csv.gz", index=False)
up = X[X.level_tomorrow > X.level_today]
print(X.shape, "| divisions", len(keep), "| escalations by year", up.date.dt.year.value_counts().sort_index().to_dict())
