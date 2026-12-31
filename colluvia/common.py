"""Shared pieces used by the training script and the app: feature list, the ensemble, and the scores."""
import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.metrics import average_precision_score

ROOT = Path(__file__).resolve().parents[1]
DATA, MODELS, RESULTS = ROOT / "data" / "processed", ROOT / "models", ROOT / "results"
LEVELS = ["No warning", "Yellow", "Amber", "Red"]
NOT_FEATURES = ("date", "district", "dsd", "level_tomorrow")


def load_panel():
    x = pd.read_csv(DATA / "landslide_panel.csv.gz", parse_dates=["date"])
    return x, [c for c in x.columns if c not in NOT_FEATURES]


def chance_up(p, today):
    """Chance that tomorrow's level is higher than today's: add up the levels above today's."""
    return (p * (np.arange(4)[None] > np.asarray(today)[:, None])).sum(1)


def scores(p, y, today):
    """Average precision for the two questions the app answers."""
    y, today = np.asarray(y), np.asarray(today)
    return dict(up=average_precision_score(y > today, chance_up(p, today)),
                amber=average_precision_score(y >= 2, p[:, 2:].sum(1)))


def meta_inputs(ps):
    """The stacking model sees the log-probabilities of the base models."""
    return np.hstack([np.log(np.clip(p, 1e-5, 1)) for p in ps])


class Ensemble:
    """LightGBM + CatBoost + Extra Trees, combined by averaging (soft voting) or by a stacked logistic regression."""

    def __init__(self):
        self.info = json.loads((MODELS / "model_info.json").read_text())
        b = joblib.load(MODELS / "ensemble.joblib")
        self.bases, self.meta, self.fill = b["bases"], b["meta"], pd.Series(b["fill"])
        self.features = self.info["features"]

    def each(self, x):
        """The probabilities from every base model on its own."""
        x = x[self.features].astype(float)
        return {n: m.predict_proba(x.fillna(self.fill) if n == "extra_trees" else x) for n, m in self.bases.items()}

    def predict_proba(self, x):
        ps = list(self.each(x).values())
        return np.mean(ps, 0) if self.meta is None else self.meta.predict_proba(meta_inputs(ps))
