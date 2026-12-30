"""Live inputs for the app: new DMC bulletins since the stored data ends, and current rain plus tomorrow's forecast."""
import importlib
import sys
import time
from pathlib import Path

import pandas as pd
import requests

from kw_common import DATA, ROOT
from kw_tables import warning_table

sys.path.insert(0, str(Path(__file__).resolve().parent))


def live_warnings(tables, today, max_pages=8):
    """Extend the stored warning table to today by reading the newest bulletins with the step 1 and step 3 code."""
    scrape, parse = importlib.import_module("01_scrape_dmc"), importlib.import_module("03_parse_landslide")
    folder = ROOT / "data" / "raw" / "landslide"
    folder.mkdir(parents=True, exist_ok=True)
    stored = pd.read_csv(DATA / "landslide_reports.csv")
    new, start = [], stored.date.max()
    for page in range(max_pages):
        rows = scrape.list_page("landslide", page * 10)
        if not rows:
            raise RuntimeError("The DMC report list did not load.")
        new += [r for r in rows if r["date"] > start]
        if min(r["date"] for r in rows) <= start:
            break
    reports, long = [stored], [pd.read_csv(DATA / "landslide_warnings_long.csv")]
    for r in new:
        if not scrape.fetch("landslide", r)["ok"]:
            continue
        row, recs, _, status = parse.parse(r)
        reports.append(pd.DataFrame([dict(file=r["file"], date=r["date"], time=r["time"], status=status)]))
        best = {}
        for d, m, lvl, *_ in recs:
            best[(d, m)] = max(lvl, best.get((d, m), 0))
        if best:
            long.append(pd.DataFrame([dict(date=r["date"], time=r["time"], file=r["file"], district=k[0], dsd=k[1], level=v)
                                      for k, v in best.items()]))
    reports, long = pd.concat(reports), pd.concat(long)
    long["id"] = long.district + "|" + long.dsd
    days = pd.date_range(today - pd.Timedelta(days=400), today)
    W, bulletin = warning_table(reports, long, tables["keep"], days)
    return W, bulletin, len(new)


def ask(g):
    q = dict(latitude=",".join(g.lat.round(3).astype(str)), longitude=",".join(g.lon.round(3).astype(str)),
             hourly="precipitation", past_days=92, forecast_days=3, timezone="Asia/Colombo")
    for k in range(4):
        try:
            a = requests.get("https://api.open-meteo.com/v1/forecast", params=q, timeout=90)
            a.raise_for_status()
            return a.json()
        except requests.RequestException:
            if k == 3:
                raise
            time.sleep(3 * (k + 1))


def live_rain(tables, today):
    """Hourly rain for the last 92 days and tomorrow's forecast for all divisions, in two requests."""
    keep = tables["keep"]
    g = tables["geo"].loc[keep]
    half = len(keep) // 2
    total, peak = {}, {}
    for c, j in zip(keep, ask(g[:half]) + ask(g[half:])):
        s = pd.Series(j["hourly"]["precipitation"], index=pd.to_datetime(j["hourly"]["time"]), dtype=float)
        total[c], peak[c] = s.resample("D").sum(min_count=20), s.resample("D").max()
    total, peak = pd.DataFrame(total), pd.DataFrame(peak)
    return total.loc[:today], peak.loc[:today], total, peak       # past rain, past peak, and tables holding tomorrow
