"""Step 1. Download the DMC archive of river-level and landslide-warning reports.

Source : Disaster Management Centre, Sri Lanka (https://www.dmc.gov.lk), public "Reports" pages.
Output : data/raw/<kind>/*.pdf and data/raw/<kind>_index.csv
Re-running is safe: files already on disk are skipped.
Usage  : python src/01_scrape_dmc.py river|landslide [max_reports]
"""
import csv, html, re, sys, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import quote
import requests

KINDS = {"river": (277, 6), "landslide": (276, 5)}      # Itemid, report_type_id
BASE = "https://www.dmc.gov.lk"
RAW = Path(__file__).resolve().parents[1] / "data" / "raw"
WORKERS, PAUSE = 3, 0.4                                  # stay gentle on a public server
S = requests.Session()
S.headers["User-Agent"] = "Mozilla/5.0 (student research, University of Moratuwa)"

def get(url, tries=4):
    for k in range(tries):
        try:
            r = S.get(url, timeout=40)
            if r.status_code == 200:
                return r
            if r.status_code == 404:
                return None
        except requests.RequestException:
            pass
        time.sleep(2 * (k + 1))
    return None

def list_page(kind, start):
    item, rid = KINDS[kind]
    r = get(f"{BASE}/index.php?option=com_dmcreports&view=reports&Itemid={item}"
            f"&report_type_id={rid}&lang=en&limitstart={start}")
    time.sleep(PAUSE)
    out = []
    for tr in re.findall(r"<tr.*?</tr>", r.text if r else "", re.S):
        link = re.search(r'href="(/images/dmcreports/[^"]+)"', tr)
        cells = [re.sub(r"\s+", " ", re.sub("<[^>]+>", " ", html.unescape(c))).strip()
                 for c in re.findall(r"<td.*?</td>", tr, re.S)]
        if link and len(cells) >= 3:
            out.append(dict(title=cells[0], date=cells[1], time=cells[2], path=html.unescape(link.group(1))))
    return out

def last_start(kind):
    item, rid = KINDS[kind]
    r = get(f"{BASE}/index.php?option=com_dmcreports&view=reports&Itemid={item}&report_type_id={rid}&lang=en")
    return max(int(x) for x in re.findall(r"start=(\d+)", r.text))

def fetch(kind, row):
    dest = RAW / kind / re.sub(r"[^A-Za-z0-9._-]", "_", Path(row["path"]).name)
    row["file"] = dest.name
    if not dest.exists():
        r = get(BASE + quote(row["path"]))
        if r is not None and r.content[:4] == b"%PDF":
            dest.write_bytes(r.content)
        time.sleep(PAUSE)
    row["ok"] = int(dest.exists())
    return row

if __name__ == "__main__":
    kind = sys.argv[1]
    limit = int(sys.argv[2]) if len(sys.argv) > 2 else 10**9
    (RAW / kind).mkdir(parents=True, exist_ok=True)
    starts = [s for s in range(0, last_start(kind) + 1, 10) if s < limit]
    with ThreadPoolExecutor(WORKERS) as ex:
        rows = [r for page in ex.map(lambda s: list_page(kind, s), starts) for r in page]
        rows = list({r["path"]: r for r in rows}.values())
        print(kind, "listed", len(rows), flush=True)
        done = []
        for i, r in enumerate(ex.map(lambda r: fetch(kind, r), rows), 1):
            done.append(r)
            if i % 200 == 0:
                print(kind, i, "of", len(rows), flush=True)
    with open(RAW / f"{kind}_index.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, ["date", "time", "title", "file", "path", "ok"])
        w.writeheader(); w.writerows(done)
    print(kind, "saved", sum(r["ok"] for r in done), "failed", sum(1 - r["ok"] for r in done), flush=True)
