"""Step 2. DS division names and centre points, and district outlines, from the Irrigation Department's public ArcGIS layers.

Output : data/processed/ds_divisions.csv and data/processed/districts.geojson
"""
import json

import pandas as pd
import requests

from kanduwatch.common import DATA

URL = "https://services3.arcgis.com/J7ZFXmR8rSmQ3FGf/arcgis/rest/services/{}/FeatureServer/0/query"


def village_divisions():
    """Every Grama Niladhari division with its centre point, 1,000 at a time."""
    rows = []
    while True:
        q = dict(f="json", where="1=1", outFields="dsd_name,district_n,province_n", returnGeometry="false",
                 returnCentroid="true", outSR=4326, resultOffset=len(rows), resultRecordCount=1000, orderByFields="FID")
        page = requests.get(URL.format("SL_GND"), params=q, timeout=90).json().get("features", [])
        if not page:
            return pd.DataFrame(rows)
        for f in page:
            c = f.get("centroid") or {}
            rows.append(dict(f["attributes"], lon=c.get("x"), lat=c.get("y")))


def district_outlines():
    """District borders, simplified to about 600 m, which is enough for the map."""
    q = dict(f="geojson", where="1=1", outFields="district_n", outSR=4326, maxAllowableOffset=0.006, geometryPrecision=3)
    d = requests.get(URL.format("SL_District"), params=q, timeout=120).json()
    for f in d["features"]:
        f["properties"] = dict(district=f["properties"]["district_n"].strip())
    return d


if __name__ == "__main__":
    DATA.mkdir(parents=True, exist_ok=True)
    g = village_divisions()
    names = ["province_n", "district_n", "dsd_name"]
    for c in names:
        g[c] = g[c].astype(str).str.strip()
    ds = g.groupby(names).agg(lat=("lat", "mean"), lon=("lon", "mean"), n_gnd=("lat", "size")).reset_index()
    ds.columns = ["province", "district", "dsd", "lat", "lon", "n_gnd"]
    ds.to_csv(DATA / "ds_divisions.csv", index=False)
    print(len(g), "village divisions ->", len(ds), "DS divisions in", ds.district.nunique(), "districts")
    outlines = district_outlines()
    (DATA / "districts.geojson").write_text(json.dumps(outlines, separators=(",", ":")))
    print(len(outlines["features"]), "district outlines")
