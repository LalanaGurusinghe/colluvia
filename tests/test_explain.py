"""The Shapley values behind "Why does it say that?"."""
from itertools import permutations

import numpy as np

from colluvia.common import Ensemble, load_panel
from colluvia.explain import GROUPS, NAMES, Explainer, ordinary_days


def test_every_input_is_in_one_group():
    model = Ensemble()
    assert sorted(f for g in GROUPS.values() for f in g) == sorted(model.features) == sorted(NAMES)


def test_same_as_trying_every_order():
    """A Shapley value is the average gain over all 120 orders in which the five groups can be added."""
    model, panel = Ensemble(), load_panel()[0]
    e = Explainer(model, ordinary_days(panel, model.features, n=10))
    x = panel[panel.date.dt.year == 2026].nlargest(1, "rain_3d")[model.features].values.astype(float)
    base, values = e.by_group(x)
    cols, slow = [[e.features.index(f) for f in g] for g in GROUPS.values()], np.zeros(5)
    for order in permutations(range(5)):
        rows = e.ordinary.copy()
        last = e.chance(rows).mean()
        for g in order:
            rows[:, cols[g]] = x[0, cols[g]]
            slow[g] += (e.chance(rows).mean() - last) / 120
            last = e.chance(rows).mean()
    assert np.allclose(values, slow)
    assert np.isclose(base + values.sum(), e.chance(x)[0])
