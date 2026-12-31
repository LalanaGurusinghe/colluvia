"""Feature building, shared by the panel builder (step 5) and the app.

Inputs are tables with one row per day and one column per division ("DISTRICT|DIVISION").
Every feature is known at the end of "today". `only` limits the output to some divisions; the averages still use all. The fc_ columns hold the forecast issued today for tomorrow.
"""
import numpy as np
import pandas as pd


def build_features(W, bulletin, rain, peak, fc, fcp, geo, last_day_only=False, only=None):
    days, keep = W.index, list(W.columns)
    rain, peak, fc, fcp = (t[keep] for t in (rain, peak, fc, fcp))
    wet = rain.fillna(0).ewm(alpha=0.15, adjust=False).mean() / 0.15      # antecedent rain: fades by 15% a day
    dist = {c: c.split("|")[0] for c in keep}
    doy = 2 * np.pi * days.dayofyear / 365.25
    national, tomorrow = W.mean(axis=1), lambda s: s.shift(-1).reindex(days)
    out = []
    for c in only or keep:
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
        f["national_mean_level"] = national
        f["national_change"] = national.diff()
        f["bulletin_today"] = bulletin
        for k in (1, 2, 3, 7, 15, 30):
            f[f"rain_{k}d"] = r.rolling(k).sum().reindex(days)
        f["rain_yesterday"] = r.shift(1).reindex(days)
        f["rain_max_hour"] = peak[c].reindex(days)
        f["wetness"] = wet[c].reindex(days)
        f["district_rain"] = rain[same].mean(axis=1).reindex(days)
        f["national_rain"] = rain.mean(axis=1).reindex(days)
        f["fc_rain_tomorrow"], f["fc_max_hour_tomorrow"] = tomorrow(fc[c]), tomorrow(fcp[c])
        f["fc_district_rain"], f["fc_national_rain"] = tomorrow(fc[same].mean(axis=1)), tomorrow(fc.mean(axis=1))
        f["doy_sin"], f["doy_cos"] = np.sin(doy), np.cos(doy)
        f["lat"], f["lon"] = geo.lat[c], geo.lon[c]
        f.insert(0, "dsd", c.split("|")[1]); f.insert(0, "district", dist[c])
        out.append((f.iloc[[-1]] if last_day_only else f).rename_axis("date").reset_index())
    return pd.concat(out, ignore_index=True)
