"""Step 4. Rainfall per DS division from Open-Meteo (free, no key, about 9 km grid).

actual   : what fell each day                      (archive API, from Dec 2019)
forecast : what was forecast about 24 h ahead      (previous-runs API, exists from 2024 only)
The forecast is used for "tomorrow" so the model never sees rain that had not fallen yet.
Each division is cached, so if the free daily quota runs out, run the script again later.
"""
import time
from pathlib import Path
import pandas as pd
import requests

P = Path(__file__).resolve().parents[1] / "data" / "processed"
CACHE = Path(__file__).resolve().parents[1] / "data" / "raw" / "openmeteo"
JOBS = {"actual": ("https://archive-api.open-meteo.com/v1/archive", "precipitation", "2019-12-01"),
        "forecast": ("https://previous-runs-api.open-meteo.com/v1/forecast", "precipitation_previous_day1", "2024-01-01")}
END = "2026-12-28"
MIN_BULLETINS = 20          # same rule as step 5: skip divisions that were hardly ever warned


def fetch(kind, r):
    f = CACHE / f"{kind}_{r.district}_{r.dsd}.csv".replace(" ", "-").replace("/", "-")
    if f.exists():
        return pd.read_csv(f)
    url, var, start = JOBS[kind]
    q = dict(latitude=round(r.lat, 3), longitude=round(r.lon, 3), start_date=start, end_date=END,
             hourly=var, timezone="Asia/Colombo")
    for k in range(8):
        try:
            a = requests.get(url, params=q, timeout=120)
            if a.ok:
                break
            if "aily" in a.text or "ourly" in a.text:
                raise SystemExit("Open-Meteo quota reached, run again later: " + a.text[:150])
            time.sleep(20)
        except requests.RequestException:
            time.sleep(5 * (k + 1))
    else:
        raise SystemExit(f"No answer for {r.dsd}")
    j = a.json()["hourly"]
    s = pd.Series(j[var], index=pd.to_datetime(j["time"]), dtype=float)
    g = s.groupby(s.index.date)
    d = pd.DataFrame(dict(total=g.sum(min_count=20), max_hour=g.max())).rename_axis("date").reset_index()
    d.insert(0, "district", r.district); d.insert(1, "dsd", r.dsd)
    d.to_csv(f, index=False); time.sleep(1.2)
    return d


if __name__ == "__main__":
    CACHE.mkdir(parents=True, exist_ok=True)
    L = pd.read_csv(P / "landslide_warnings_long.csv")
    n = L[L.date < "2025-01-01"].groupby(["district", "dsd"]).date.nunique()
    D = pd.read_csv(P / "ds_divisions_full.csv").drop_duplicates(["district", "dsd"])
    D = D.merge(n[n >= MIN_BULLETINS].reset_index()[["district", "dsd"]])
    out = {}
    for kind in JOBS:
        rows = []
        for i, r in enumerate(D.itertuples(), 1):
            rows.append(fetch(kind, r))
            if i % 20 == 0:
                print(kind, i, "of", len(D), flush=True)
        out[kind] = pd.concat(rows)
    k = ["district", "dsd", "date"]
    R = out["actual"].rename(columns=dict(total="rain_mm", max_hour="rain_max_hour_mm")).merge(
        out["forecast"].rename(columns=dict(total="fc_rain_mm", max_hour="fc_max_hour_mm")), on=k, how="left")
    R["date"] = R.date.astype(str)
    R.round(2).to_csv(P / "rainfall_daily.csv.gz", index=False)
    print(R.shape, "missing rain", int(R.rain_mm.isna().sum()))
