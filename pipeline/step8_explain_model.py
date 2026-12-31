"""Step 8. Explain the whole model: Shapley values for every input, on a sample of the 2026 forecasts.

Half of the sample are forecasts with a raised chance and half are ordinary, because quiet days alone would show almost nothing.
Output : results/xai.json, shown in the "Why does it say that?" part of the app
"""
import json

import numpy as np
import pandas as pd

from colluvia.common import RESULTS, Ensemble, load_panel
from colluvia.explain import GROUPS, NAMES, UNITS, Explainer, ordinary_days

SAMPLE, ORDERS, SHOW, SEED = 400, 96, 12, 42

if __name__ == "__main__":
    model, (panel, _) = Ensemble(), load_panel()
    test = panel[panel.date.dt.year == 2026].reset_index(drop=True)
    x = Explainer(model, ordinary_days(panel, model.features))
    chance = x.chance(test[model.features].values.astype(float))
    raised, can_rise = chance >= model.info["watch"], test.level_today < 3
    rows = pd.concat([test[can_rise & k].sample(SAMPLE // 2, random_state=SEED) for k in (raised, ~raised)])
    X = rows[model.features].values.astype(float)
    S = x.by_input(X, ORDERS, SEED)
    size = np.abs(S).mean(0) * 100
    G = np.array([x.by_group(r)[1] for r in X])
    inputs = [dict(id=f, name=NAMES[f], unit=UNITS.get(f, ""), size=round(float(size[i]), 2), value=np.round(np.nan_to_num(X[:, i]), 2).tolist(), points=np.round(S[:, i] * 100, 1).tolist())
              for f, i in ((model.features[i], i) for i in np.argsort(-size)[:SHOW])]
    out = dict(sample=SAMPLE, method="Shapley values", inputs=inputs, groups=[dict(name=n, size=round(float(v), 2)) for n, v in zip(GROUPS, np.abs(G).mean(0) * 100)])
    (RESULTS / "xai.json").write_text(json.dumps(out, separators=(",", ":")))
    print("average size, in points:", {i["name"]: i["size"] for i in inputs}, "\ngroups:", {g["name"]: g["size"] for g in out["groups"]})
