"""Step 7. Elevation grid and district outlines for the 3D map (NASA SRTM, from the open Terrain Tiles set on AWS)."""
import gzip
import json

import numpy as np
import requests

from kanduwatch.common import DATA, ROOT

WEST, EAST, SOUTH, NORTH, CELL = 79.70, 81.50, 5.88, 7.86, 9            # one grid step is 9 SRTM pixels, about 280 m
OUT = ROOT / "web" / "data"
LAKE = 8192                                                             # added to the height of reservoirs and lakes


def tile(lat, lon):
    u = f"https://elevation-tiles-prod.s3.amazonaws.com/skadi/N{lat:02d}/N{lat:02d}E{lon:03d}.hgt.gz"
    a = np.frombuffer(gzip.decompress(requests.get(u, timeout=120).content), ">i2").reshape(3601, 3601).astype("float32")
    return np.where(a < 0, 0, a)


def fill(ring, lons, lats):
    """Which grid points lie in a polygon, one row at a time (even-odd rule)."""
    hit = np.zeros((len(lats), len(lons)), bool)
    x0, y0, x1, y1 = ring[:-1, 0], ring[:-1, 1], ring[1:, 0], ring[1:, 1]
    for r, y in enumerate(lats):
        k = (y0 > y) != (y1 > y)
        if k.any():
            cross = np.sort((x1[k] - x0[k]) * (y - y0[k]) / (y1[k] - y0[k]) + x0[k])
            hit[r] = np.searchsorted(cross, lons) % 2 == 1
    return hit


def around(a):
    pad = np.pad(a, 1)
    return sum(pad[1 + i:pad.shape[0] - 1 + i, 1 + j:pad.shape[1] - 1 + j].astype(int) for i in (-1, 0, 1) for j in (-1, 0, 1))


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    big = np.vstack([np.hstack([tile(la, lo)[:3600, :3600] for lo in (79, 80, 81)]) for la in (7, 6, 5)])   # north to south
    step = CELL / 3600
    rows, cols = round((NORTH - SOUTH) / step), round((EAST - WEST) / step)
    top, left = round((8 - NORTH) * 3600), round((WEST - 79) * 3600)
    block = big[top:top + rows * CELL, left:left + cols * CELL].reshape(rows, CELL, cols, CELL)
    grid, flat = block.mean((1, 3)), block.max((1, 3)) == block.min((1, 3))
    lons, lats = WEST + (np.arange(cols) + .5) * step, NORTH - (np.arange(rows) + .5) * step

    land, lines = np.zeros(grid.shape, bool), []
    for f in json.loads((DATA / "districts.geojson").read_text())["features"]:
        g = f["geometry"]
        for poly in (g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]):
            ring = np.array(poly[0])
            land |= fill(ring, lons, lats)
            box = (ring[:, 0] > WEST - .1) & (ring[:, 0] < EAST + .1) & (ring[:, 1] > SOUTH - .1) & (ring[:, 1] < NORTH + .1)
            if box.any() and len(ring) > 12:
                lines.append(ring.round(4).tolist())
    for _ in range(8):                                      # close the thin gaps between neighbouring district outlines
        land |= around(land) >= 5
    lake = flat & land & (grid > 3)                         # SRTM stores standing water as perfectly level ground
    lake &= around(lake) >= 4
    lake |= land & (around(lake) >= 5)
    out = np.where(land, np.maximum(grid, 2).round() + LAKE * lake, -1).astype("<i2")                       # -1 marks the sea
    (OUT / "terrain.bin").write_bytes(out.tobytes())
    (OUT / "terrain.json").write_text(json.dumps(dict(west=float(lons[0]), north=float(lats[0]), step=step, rows=rows, cols=cols, lines=lines), separators=(",", ":")))
    print(out.shape, "highest", int(grid.max()), "m, land share", land.mean().round(2), "lake share", lake.mean().round(4), "outlines", len(lines))
