"""Step 2. DS division centroids + river-gauge metadata from the Irrigation Department's public ArcGIS layers."""
import requests, pandas as pd
from pathlib import Path
OUT = Path(__file__).resolve().parents[1] / "data" / "processed"; OUT.mkdir(parents=True, exist_ok=True)
B = "https://services3.arcgis.com/J7ZFXmR8rSmQ3FGf/arcgis/rest/services"
rows, off = [], 0
while True:
    p = dict(f="json", where="1=1", outFields="dsd_name,district_n,province_n", returnGeometry="false",
             returnCentroid="true", outSR=4326, resultOffset=off, resultRecordCount=1000, orderByFields="FID")
    d = requests.get(f"{B}/SL_GND/FeatureServer/0/query", params=p, timeout=90).json()
    fs = d.get("features", [])
    if not fs: break
    rows += [dict(f["attributes"], lon=(f.get("centroid") or {}).get("x"), lat=(f.get("centroid") or {}).get("y")) for f in fs]
    off += len(fs)
g = pd.DataFrame(rows)
for c in ("dsd_name", "district_n", "province_n"): g[c] = g[c].astype(str).str.strip()
ds = g.groupby(["province_n", "district_n", "dsd_name"]).agg(lat=("lat", "mean"), lon=("lon", "mean"), n_gnd=("lat", "size")).reset_index()
ds.columns = ["province", "district", "dsd", "lat", "lon", "n_gnd"]; ds.to_csv(OUT / "ds_divisions.csv", index=False)
h = requests.get(f"{B}/hydrostations/FeatureServer/0/query", params=dict(f="json", where="1=1", outFields="*", returnGeometry="false"), timeout=60).json()
h = pd.DataFrame([f["attributes"] for f in h["features"]]); h["basin"] = h["basin"].str.strip(); h.to_csv(OUT / "river_stations.csv", index=False)
print(len(g), "GN divisions ->", len(ds), "DS divisions;", ds.district.nunique(), "districts;", len(h), "gauges")
