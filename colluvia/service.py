"""Everything the website asks for: the 2026 forecasts, one division's reasons, what-if questions and live forecasts."""
import json
import secrets
from functools import lru_cache

import numpy as np
import pandas as pd

from colluvia.common import LEVELS, RESULTS, Ensemble, chance_up, load_panel
from colluvia.explain import GROUPS, Explainer, ordinary_days
from colluvia.features import build_features
from colluvia.tables import load_tables

WINDOW = 400                       # days of history, so the longest-running features are exact
VISITORS = 8                      # live forecasts kept for visitors who fetched the rain themselves
GRID = [0, 5, 10, 20, 35, 50, 75, 100, 150]     # mm, for the rain grid


def nice(s):
    return s.replace("GALLE4GRAVETS", "GALLE FOUR GRAVETS").title()


def whole(a, scale=1):
    return np.rint(np.nan_to_num(np.asarray(a, float)) * scale).astype(int).tolist()


class Service:
    def __init__(self):
        self.model, self.tables, self.live = Ensemble(), load_tables(), {}
        self.explainer = Explainer(self.model, ordinary_days(load_panel()[0], self.model.features))
        self.keep, self.bulletins = self.tables["keep"], None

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
            metrics=json.loads((RESULTS / "metrics.json").read_text()), xai=json.loads((RESULTS / "xai.json").read_text()))

    # ---- one division: reasons and what-if ----------------------------------------------------
    def source(self, day):
        if str(day).startswith("live"):
            if day not in self.live:
                raise LookupError("This live forecast has expired. Press \"Get today's forecast\" again.")
            return self.live[day]["tables"], self.live[day]["day"]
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
        """One forecast with everything behind it: each model's answer, the reasons, and the last 30 days."""
        x = self.row(day, division, change)
        level, each = int(x.level_today.iloc[0]), self.model.each(x)
        p = np.mean([q[0] for q in each.values()], 0)
        up = lambda q: round(float(q[level + 1:].sum()), 4)
        base, parts = self.explainer.by_group(x[self.model.features].values) if level < 3 else (0, [])      # Red can't go up
        t, d = self.source(day)
        last = pd.date_range(d - pd.Timedelta(days=29), d)
        rain, levels = t["rain"][division].reindex(last), t["W"][division].reindex(last)
        today, forecast = (round(float(np.nan_to_num(x[c].iloc[0])), 1) for c in ("rain_1d", "fc_rain_tomorrow"))
        return dict(level=level, p=[round(float(v), 4) for v in p], up=up(p), rain=today, forecast=forecast, base=round(float(base), 4),
                    reasons=[dict(name=n, points=round(float(v) * 100, 1), fact=f) for n, v, f in zip(GROUPS, parts, self.facts(x.iloc[0], t["W"].loc[d], division, forecast))],
                    models=[dict(name=n, up=up(q[0]), p=[round(float(v), 4) for v in q[0]]) for n, q in each.items()],
                    history=dict(rain=whole([*rain[:-1], today]), level=whole([*levels[:-1], level])))

    @staticmethod
    def facts(x, W, division, forecast):
        """The values behind each group of inputs, in words."""
        others = int((W.drop(division) > 0).sum())
        return [f"{LEVELS[int(x.level_today)] if x.level_today else 'No warning'} today, {int(x.warn_days_30)} warning day{'s' * (int(x.warn_days_30) != 1)} in the last 30",
                f"{others or 'None'} of the other {len(W) - 1} divisions under a warning today",
                f"{x.rain_1d:.0f} mm today, {x.rain_3d:.0f} mm in 3 days, {x.rain_30d:.0f} mm in 30 days",
                "No forecast stored for this day" if np.isnan(x.fc_rain_tomorrow) else f"{forecast:.0f} mm",
                f"{nice(division.split('|')[1])}, {(W.name + pd.Timedelta(days=1)):%B}"]

    def rain_grid(self, day, division):
        """The chance of going up for every mix of rain today and rain forecast for tomorrow, with all else as it was."""
        level = int(self.source(day)[0]["W"].loc[self.source(day)[1], division])
        now = self.explain(day, division)
        first = [self.row(day, division, dict(level=level, rain=r, forecast=now["forecast"])) for r in GRID]
        second = [self.row(day, division, dict(level=level, rain=now["rain"], forecast=f)) for f in GRID]
        fc, rows = [c for c in self.model.features if c.startswith("fc_")], []
        for f in second:                                               # rain that fell and rain forecast feed separate inputs, so they can be combined
            for r in first:
                x = r.copy()
                x[fc] = f[fc].values
                rows.append(x)
        x = pd.concat(rows)
        up = chance_up(self.model.predict_proba(x), x.level_today).reshape(len(GRID), len(GRID))
        return dict(mm=GRID, up=[whole(r, 1000) for r in up], level=level, rain=now["rain"], forecast=now["forecast"], now=now["up"])

    # ---- live ---------------------------------------------------------------------------------
    def load_live(self, hourly=None):
        """Forecast from the newest bulletins and rain. Rain sent by a visitor's browser gets its own key, so nobody else sees it."""
        from colluvia.live import fetch_rain, live_warnings, rain_request, rain_tables
        now = pd.Timestamp.now("Asia/Colombo").tz_localize(None)
        fresh = lambda x: x and now - x["loaded"] < pd.Timedelta(minutes=60) and now.date() == x["loaded"].date()
        if hourly is None and fresh(self.live.get("live")):
            return self.live["live"]["answer"]
        t, today = self.tables, now.normalize()
        if not fresh(self.bulletins):
            self.bulletins = dict(loaded=now, found=live_warnings(t, today))
        W, b, new = self.bulletins["found"]
        ask = rain_request(t, today)
        fc, fcp = rain_tables(fetch_rain(ask["urls"]) if hourly is None else hourly, ask["hours"], self.keep)
        rain, peak = fc.loc[:today], fcp.loc[:today]
        s = slice(today - pd.Timedelta(days=WINDOW), today)
        old = lambda k: t[k].loc[s.start:rain.index.min() - pd.Timedelta(days=1)]
        lt = dict(t, W=W.loc[s], bulletin=b.loc[s], rain=pd.concat([old("rain"), rain]), peak=pd.concat([old("peak"), peak]), fc=fc, fcp=fcp)
        x = build_features(lt["W"], lt["bulletin"], lt["rain"], lt["peak"], fc, fcp, t["geo"], last_day_only=True)
        p = self.model.predict_proba(x)
        key = "live" if hourly is None else "live-" + secrets.token_hex(6)
        answer = dict(key=key, day=str(today.date()), loaded=now.strftime("%H:%M"), new_bulletins=new, up=whole(chance_up(p, x.level_today), 1000), p=[whole(p[:, i], 1000) for i in range(4)],
                      today=whole(x.level_today), rain=whole(x.rain_1d), forecast=whole(x.fc_rain_tomorrow))
        self.live[key] = dict(tables=lt, day=today, loaded=now, answer=answer)
        for k in [k for k in self.live if k != "live"][:-VISITORS]:
            self.live.pop(k, None)
        return answer
