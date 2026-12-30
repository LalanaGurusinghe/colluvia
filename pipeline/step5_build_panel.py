"""Step 5. Build the model table: one row per DS division per day, with tomorrow's level as the target."""
from kanduwatch.common import DATA
from kanduwatch.features import build_features
from kanduwatch.tables import load_tables

if __name__ == "__main__":
    t = load_tables()
    X = build_features(t["W"], t["bulletin"], t["rain"], t["peak"], t["fc"], t["fcp"], t["geo"])
    nxt = t["W"].shift(-1).unstack().rename_axis(["id", "date"]).rename("level_tomorrow").reset_index()
    nxt[["district", "dsd"]] = nxt.id.str.split("|", expand=True)
    X = X.merge(nxt.drop(columns="id"), on=["date", "district", "dsd"])
    X = X.dropna(subset=[c for c in X.columns if not c.startswith("fc_")])      # forecasts are blank before 2024
    X["level_tomorrow"] = X.level_tomorrow.astype(int)
    X.round(4).to_csv(DATA / "landslide_panel.csv.gz", index=False)
    up = X[X.level_tomorrow > X.level_today]
    print(X.shape, "| escalations by year", up.date.dt.year.value_counts().sort_index().to_dict())
