"""Step 3. Turn landslide early-warning PDFs into one row per (report, DS division, level)."""
import re, sys, csv
from pathlib import Path
from multiprocessing import Pool
import pandas as pd, pdfplumber
from rapidfuzz import process, fuzz
ROOT = Path(__file__).resolve().parents[1]; RAW = ROOT/"data/raw"; OUT = ROOT/"data/processed"
DS = pd.read_csv(OUT/"ds_divisions.csv")
# Nuwara Eliya was re-divided; these newer divisions are missing from the ArcGIS layer. Town coordinates, approximate.
NEW = [("NUWARA ELIYA","NORWOOD",6.836,80.613),("NUWARA ELIYA","THALAWAKELE",6.937,80.660),
       ("NUWARA ELIYA","NILDANDAHINNA",7.080,80.890),("NUWARA ELIYA","MATHURATA",7.010,80.800)]
DS = pd.concat([DS, pd.DataFrame([dict(province="CENTRAL",district=a,dsd=b,lat=c,lon=e,n_gnd=0) for a,b,c,e in NEW if b not in set(DS.dsd)])], ignore_index=True)
ALIAS = {"NUWARAELIYA": "NUWARA ELIYA", "MONERAGALA": "MONARAGALA", "RATHNAPURA": "RATNAPURA", "KALUTHARA": "KALUTARA", "KEGALLA": "KEGALLE"}
DIST = list(DS.district.unique())
SPELL = {"GALLE FOUR GRAVETS": "GALLE4GRAVETS", "LAGGALA PALLEGAMA": "LAGGALA", "ABANGANGA KORALE": "AMBANGANGA",
         "ALPITIYA": "ELPITIYA", "MATARA": "MATARA FOUR GRAVETS", "HAPUTALE BANDARAWELA": "HAPUTALE",
         "BADURALIYA": "PALINDANUWARA", "BADURALIA": "PALINDANUWARA"}
JUNK = re.compile(r"divisional\s+secretariat\w*|division\s*\(s\)|divisions?|\(?\bDSDs?\b\)?|(and\s+)?surrounding\s+areas?\.?|\(s\)", re.I)

def district(s):
    s = re.sub(r"[^A-Za-z ]", " ", s or ""); s = re.sub(r"\s+", " ", s).strip().upper()
    s = ALIAS.get(s, s)
    if not s: return None
    m = process.extractOne(s, DIST, scorer=fuzz.ratio, score_cutoff=80)
    return m[0] if m else None

def names(cell):
    s = JUNK.sub(" , ", (cell or "").replace("\n", " "))
    s = re.sub(r"[^A-Za-z,&/ \-]", " ", s)              # drops * and arrows
    s = re.sub(r"\band\b|&|/", ",", s, flags=re.I)
    return [x for x in (re.sub(r"\s+", " ", p).strip(" -") for p in s.split(",")) if 2 < len(x) <= 32]

def match(name, dist):
    name = SPELL.get(name.upper(), name)
    pool = DS[DS.district == dist].dsd.tolist()
    m = process.extractOne(name.upper(), pool, scorer=fuzz.ratio, score_cutoff=70)
    return (m[0], round(m[1])) if m else (None, 0)

def parse(row):
    f = RAW/"landslide"/row["file"]; recs, unk, status = [], [], "no_table"
    try:
        with pdfplumber.open(f) as pdf:
            text = "\n".join((p.extract_text() or "") for p in pdf.pages)
            if len(text) < 80: return row, recs, unk, "scanned"
            cur = None
            for p in pdf.pages:
                for t in p.extract_tables():
                    for r in t:
                        r = [c or "" for c in r]
                        if len(r) < 4: continue
                        if any("Level 1" in c for c in r): status = "ok"; continue
                        if status != "ok": continue
                        d = district(r[0]); cur = d or (cur if not r[0].strip() else None)
                        if not cur: continue
                        for lvl, c in enumerate(r[-3:], 1):
                            for n in names(c):
                                m, sc = match(n, cur)
                                if m: recs.append((cur, m, lvl, n, sc))
                                else: unk.append((cur, n))
            v = re.search(r"From\s+(\d\d)[:.]?(\d\d).{0,12}?(\d\d)[./](\d\d)[./](\d{4})", text, re.S)
            row["valid_from"] = f"{v[5]}-{v[4]}-{v[3]} {v[1]}:{v[2]}" if v else ""
            u = re.search(r"Update\s*:\s*(\d+)", text); row["update_no"] = u[1] if u else ""
            if status == "ok" and not recs: status = "empty"
    except Exception as e:
        status = "error:" + type(e).__name__
    return row, recs, unk, status

if __name__ == "__main__":
    idx = [r for r in csv.DictReader(open(RAW/"landslide_index.csv", encoding="utf-8")) if r["ok"] == "1"]
    if len(sys.argv) > 1: idx = idx[::int(sys.argv[1])]
    with Pool() as p: res = p.map(parse, idx, chunksize=4)
    reps, long, unk = [], [], []
    for row, recs, un, st in res:
        reps.append(dict(file=row["file"], date=row["date"], time=row["time"], valid_from=row.get("valid_from", ""), update_no=row.get("update_no", ""), status=st, n=len(recs)))
        best = {}
        for d, m, l, raw, sc in recs: best[(d, m)] = max(l, best.get((d, m), 0))
        long += [dict(date=row["date"], time=row["time"], file=row["file"], district=k[0], dsd=k[1], level=l) for k, l in best.items()]
        unk += un
    R = pd.DataFrame(reps); L = pd.DataFrame(long)
    DS.to_csv(OUT/"ds_divisions_full.csv", index=False)

    R.to_csv(OUT/"landslide_reports.csv", index=False); L.to_csv(OUT/"landslide_warnings_long.csv", index=False)
    print(pd.crosstab(R.date.str[:4], R.status)); print("rows", len(L), "| levels", L.level.value_counts().to_dict(), "| DS divisions", L.groupby(["district","dsd"]).ngroups)
    print("unmatched", len(unk), pd.Series(["|".join(x) for x in unk]).value_counts().head(25).to_dict())
