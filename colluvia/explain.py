"""Explainable AI: why the model gives a chance, measured with Shapley values (Lundberg and Lee, 2017).

A Shapley value shares the gap between an ordinary day and this forecast fairly between the inputs, so the parts add up
exactly. They are worked out on the final chance of the whole ensemble, not on one of its models.
"""
from itertools import combinations
from math import factorial

import numpy as np
import pandas as pd

from colluvia.common import chance_up

GROUPS = {"Today's warning and its recent history": ["level_today", "level_lag1", "level_lag2", "level_lag3", "warn_days_7", "warn_days_30", "max_level_7", "days_in_warning"],
          "Warnings in other divisions": ["district_mean_level", "national_mean_level", "national_change", "bulletin_today"],
          "Rain that has already fallen": ["rain_1d", "rain_2d", "rain_3d", "rain_7d", "rain_15d", "rain_30d", "rain_yesterday", "rain_max_hour", "wetness", "district_rain", "national_rain"],
          "Rain forecast for tomorrow": ["fc_rain_tomorrow", "fc_max_hour_tomorrow", "fc_district_rain", "fc_national_rain"],
          "Place and time of year": ["lat", "lon", "doy_sin", "doy_cos"]}
NAMES = {"level_today": "Warning level today", "level_lag1": "Level 1 day ago", "level_lag2": "Level 2 days ago", "level_lag3": "Level 3 days ago", "warn_days_7": "Warning days in the last 7",
         "warn_days_30": "Warning days in the last 30", "max_level_7": "Highest level in 7 days", "days_in_warning": "Days in a row under a warning", "district_mean_level": "Average level in the district",
         "national_mean_level": "Average level in all divisions", "national_change": "Change in all divisions since yesterday", "bulletin_today": "A bulletin came out today", "rain_1d": "Rain today",
         "rain_2d": "Rain in 2 days", "rain_3d": "Rain in 3 days", "rain_7d": "Rain in 7 days", "rain_15d": "Rain in 15 days", "rain_30d": "Rain in 30 days", "rain_yesterday": "Rain yesterday",
         "rain_max_hour": "Heaviest hour today", "wetness": "Wetness of the ground", "district_rain": "District rain today", "national_rain": "Rain today, all divisions", "fc_rain_tomorrow": "Rain forecast for tomorrow",
         "fc_max_hour_tomorrow": "Heaviest hour forecast", "fc_district_rain": "District rain forecast", "fc_national_rain": "Rain forecast, all divisions", "lat": "Latitude", "lon": "Longitude", "doy_sin": "Time of year (1)", "doy_cos": "Time of year (2)"}
UNITS = {**{f: "mm" for f in NAMES if "rain" in f and "days" not in f}, "rain_max_hour": "mm", "fc_max_hour_tomorrow": "mm", "wetness": "mm", "warn_days_7": "days", "warn_days_30": "days", "days_in_warning": "days"}


def ordinary_days(panel, features, n=60, seed=42):
    """The comparison: random division-days from 2024 and 2025, the training years that have rain forecasts."""
    return panel[panel.date.dt.year.between(2024, 2025)].sample(n, random_state=seed)[features].astype(float)


class Explainer:
    def __init__(self, model, ordinary):
        self.model, self.features, self.ordinary = model, model.features, ordinary[model.features].values.astype(float)
        self.today = self.features.index("level_today")

    def chance(self, a):
        """Chance of the warning going up, for rows of inputs."""
        return chance_up(self.model.predict_proba(pd.DataFrame(a, columns=self.features)), a[:, self.today])

    def by_group(self, x, groups=GROUPS):
        """Exact Shapley values for groups of inputs. Returns the ordinary chance and one value per group."""
        x, n, m = np.asarray(x, float).ravel(), len(groups), len(self.ordinary)
        cols = [[self.features.index(f) for f in g] for g in groups.values()]
        sets = [s for k in range(n + 1) for s in combinations(range(n), k)]
        rows = np.tile(self.ordinary, (len(sets), 1))                        # ordinary days, with some groups set to this day's values
        for i, s in enumerate(sets):
            for g in s:
                rows[i * m:(i + 1) * m, cols[g]] = x[cols[g]]
        v = dict(zip(sets, self.chance(rows).reshape(len(sets), m).mean(1)))
        weight = [factorial(k) * factorial(n - k - 1) / factorial(n) for k in range(n)]
        out = [sum(weight[len(s)] * (v[tuple(sorted(s + (g,)))] - v[s]) for s in sets if g not in s) for g in range(n)]
        return v[()], np.array(out)

    def by_input(self, X, orders=48, seed=42):
        """Shapley values for every single input, estimated by adding the inputs in many random orders (and each order reversed)."""
        rng, X = np.random.default_rng(seed), np.asarray(X, float)
        n, out = X.shape[1], np.zeros(X.shape)
        for i, x in enumerate(X):
            half = [rng.permutation(n) for _ in range(orders // 2)]
            perms, start = half + [p[::-1] for p in half], self.ordinary[rng.integers(len(self.ordinary), size=orders // 2)]
            rows = np.repeat(np.vstack([start, start]), n + 1, axis=0)
            for j, p in enumerate(perms):
                for k, f in enumerate(p):
                    rows[j * (n + 1) + k + 1:(j + 1) * (n + 1), f] = x[f]
            steps = np.diff(self.chance(rows).reshape(orders, n + 1), axis=1)
            for p, s in zip(perms, steps):
                out[i, p] += s / orders
        return out
