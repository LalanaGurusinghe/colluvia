"""Everything the website asks for: the 2026 forecasts, one division's reasons, what-if questions and live forecasts."""
import json
from functools import lru_cache

import numpy as np
import pandas as pd

from kw_common import LEVELS, RESULTS, Ensemble, chance_up, load_panel
from kw_features import build_features
from kw_tables import load_tables

WINDOW = 400                       # days of history, so the longest-running features are exact
GROUPS = {"Today's warning and its recent history": ["level_today", "level_lag1", "level_lag2", "level_lag3", "warn_days_7", "warn_days_30", "max_level_7", "days_in_warning"],
          "Warnings in other divisions": ["district_mean_level", "national_mean_level", "national_change", "bulletin_today"],
          "Rain that has already fallen": ["rain_1d", "rain_2d", "rain_3d", "rain_7d", "rain_15d", "rain_30d", "rain_yesterday", "rain_max_hour", "wetness", "district_rain", "national_rain"],
          "Rain forecast for tomorrow": ["fc_rain_tomorrow", "fc_max_hour_tomorrow", "fc_district_rain", "fc_national_rain"],
          "Time of year": ["doy_sin", "doy_cos"]}


def nice(s):
    return s.replace("GALLE4GRAVETS", "GALLE FOUR GRAVETS").title()


def whole(a, scale=1):
    return np.rint(np.nan_to_num(np.asarray(a, float)) * scale).astype(int).tolist()


class Service:
    def __init__(self):
        self.model, self.tables, self.live = Ensemble(), load_tables(), None
        panel, features = load_panel()
        self.typical = panel[features].median()
        self.keep = self.tables["keep"]

    # ---- the whole test year, worked out once -------------------------------------------------
    @lru_cache(maxsize=1)
    def year(self):
        t, geo, info = self.tables, self.tables["geo"], self.model.info
        d = pd.read_csv(RESULTS / "test_predictions_2026.csv.gz", parse_dates=["date"])
        d["id"] = d.district + "|" + d.dsd
        days = sorted(d.date.unique())
        cube = lambda v: d.pivot(index="date", columns="id", values=v).loc[days, self.keep].values
        nxt = [x + pd.Timedelta(days=1) for x in days]
        return dict(
            divisions=[dict(id=c, name=nice(c.split("|")[1]), district=nice(c.split("|")[0]), lat=round(geo.lat[c], 4), lon=round(geo.lon[c], 4)) for c in self.keep],
            days=[str(x.date()) for x in days], levels=LEVELS, raised=info["watch"], high=info["high_risk"],
            up=whole(cube("p_up").ravel(), 1000), p=[whole(cube(f"p{i}").ravel(), 1000) for i in range(4)],
            today=whole(cube("level_today").ravel()), next=whole(cube("level_tomorrow").ravel()),
            rain=whole(t["rain"].loc[days, self.keep].values.ravel()), forecast=whole(t["fc"].reindex(nxt)[self.keep].values.ravel()),
            metrics=json.loads((RESULTS / "metrics.json").read_text()))

    # ---- one division: reasons and what-if ----------------------------------------------------
    def source(self, day):
        if day == "live":
            if self.live is None:
                raise LookupError("Load the live forecast first.")
            return self.live["tables"], self.live["day"]
        return self.tables, pd.Timestamp(day)

    def row(self, day, division, change=None):
        t, day = self.source(day)
        s = slice(day - pd.Timedelta(days=WINDOW), day)
        W, b, rain, peak = (t[k].loc[s].copy() for k in ("W", "bulletin", "rain", "peak"))
        nxt = day + pd.Timedelta(days=1)
        fc, fcp = t["fc"].reindex([day, nxt]).copy(), t["fcp"].reindex([day, nxt]).copy()
        if change:
            near = [x for x in self.keep if x.split("|")[0] == division.split("|")[0]]
            W.loc[day, division] = change["level"]
            b.loc[day] = max(int(b.loc[day]), int(change["level"] > 0))
            for tab, pk, d, mm in ((rain, peak, day, change["rain"]), (fc, fcp, nxt, change["forecast"])):
                old = tab.loc[d, division]
                pk.loc[d, near] = pk.loc[d, division] * mm / old if old > 1 else 0.35 * mm   # keep the day's shape of rain
                tab.loc[d, near] = mm                                                        # rain covers the whole district
        span = pd.date_range(s.start, nxt)
        return build_features(W, b, rain, peak, fc.reindex(span), fcp.reindex(span), t["geo"], last_day_only=True, only=[division])

    def explain(self, day, division, change=None):
        """Chances for one division, and how far the chance moves when a group of inputs is set to its everyday value."""
        x = self.row(day, division, change)
        rows = [x]
        for cols in GROUPS.values():
            z = x.copy()
            z[cols] = self.typical[cols].values
            rows.append(z)
        p, level = self.model.predict_proba(pd.concat(rows)), int(x.level_today.iloc[0])
        up = chance_up(p, [level] * len(rows))
        return dict(level=level, p=[round(float(v), 4) for v in p[0]], up=round(float(up[0]), 4),
                    rain=round(float(x.rain_1d.iloc[0]), 1), forecast=round(float(np.nan_to_num(x.fc_rain_tomorrow.iloc[0])), 1),
                    reasons=[dict(name=n, points=round(float(up[0] - u) * 100, 1)) for n, u in zip(GROUPS, up[1:])] if level < 3 else [])

    # ---- live ---------------------------------------------------------------------------------
    def load_live(self):
        from kw_live import live_rain, live_warnings
        now = pd.Timestamp.now("Asia/Colombo").tz_localize(None)
        if self.live and now - self.live["loaded"] < pd.Timedelta(minutes=60):
            return self.live["answer"]
        t, today = self.tables, now.normalize()
        W, b, new = live_warnings(t, today)
        rain, peak, fc, fcp = live_rain(t, today)
        old = t["rain"].index < rain.index.min()
        lt = dict(t, W=W, bulletin=b, rain=pd.concat([t["rain"][old], rain]), peak=pd.concat([t["peak"][old], peak]), fc=fc, fcp=fcp)
        s, nxt = slice(today - pd.Timedelta(days=WINDOW), today), today + pd.Timedelta(days=1)
        x = build_features(lt["W"].loc[s], lt["bulletin"].loc[s], lt["rain"].loc[s], lt["peak"].loc[s], fc, fcp, t["geo"], last_day_only=True)
        p = self.model.predict_proba(x)
        answer = dict(day=str(today.date()), loaded=now.strftime("%H:%M"), new_bulletins=new, up=whole(chance_up(p, x.level_today), 1000), p=[whole(p[:, i], 1000) for i in range(4)],
                      today=whole(x.level_today), rain=whole(x.rain_1d), forecast=whole(x.fc_rain_tomorrow))
        self.live = dict(tables=lt, day=today, loaded=now, answer=answer)
        return answer
