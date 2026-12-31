"""Live inputs for the app: new DMC bulletins since the stored data ends, and current rain plus tomorrow's forecast."""
import time

import pandas as pd
import requests

from colluvia.common import DATA, ROOT
from colluvia.tables import warning_table


def live_warnings(tables, today, max_pages=8):
    """Extend the stored warning table to today by reading the newest bulletins with the step 1 and step 3 code."""
    from pipeline import step1_scrape_bulletins as scrape, step3_read_bulletins as parse     # loaded only when needed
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


def rain_request(tables, today):
    """The addresses to read, one for each half of the divisions. Only days newer than the stored rain are asked for, because
    Open-Meteo counts a long period as many calls."""
    past = min(92, max(2, (today - tables["rain"].index.max()).days + 2))
    g, half = tables["geo"].loc[tables["keep"]], len(tables["keep"]) // 2
    line = lambda c: ",".join(c.round(3).astype(str))
    urls = [f"https://api.open-meteo.com/v1/forecast?latitude={line(h.lat)}&longitude={line(h.lon)}&hourly=precipitation"
            f"&past_days={past}&forecast_days=2&timezone=Asia%2FColombo" for h in (g[:half], g[half:])]
    return dict(urls=urls, hours=pd.date_range(today - pd.Timedelta(days=past), periods=(past + 2) * 24, freq="h"))


def fetch_rain(urls):
    """Hourly rain for every division, in order. A refusal is not repeated: asking again would only be refused again."""
    out = []
    for u in urls:
        for k in range(3):
            try:
                a = requests.get(u, timeout=60)
                a.raise_for_status()
                break
            except requests.RequestException as e:
                if k == 2 or e.response is not None:
                    raise
                time.sleep(2)
        out += [x["hourly"]["precipitation"] for x in a.json()]
    return out


def rain_tables(hourly, hours, keep):
    """Daily total and heaviest hour, one row per day and one column per division."""
    if len(hourly) != len(keep) or any(len(h) != len(hours) for h in hourly):
        raise ValueError("The rain data does not cover every division and hour.")
    h = pd.DataFrame(dict(zip(keep, hourly)), index=hours, dtype=float).resample("D")
    return h.sum(min_count=20), h.max()
