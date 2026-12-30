"""Step 6. Tune, stack and test.

Time order is kept everywhere: a model is always scored on a year that comes after its training years.
  tuning       : train on earlier years, score on 2023, 2024 and 2025 in turn (Optuna)
  combining    : soft voting or a logistic-regression stack, chosen on 2023 to 2025 by the tuning objective
  risk bands   : cut-offs taken from out-of-fold predictions for 2022 to 2025
  final test   : 2026
"""
import json
import time
import warnings

import joblib
import lightgbm as lgb
import numpy as np
import optuna
import pandas as pd
from catboost import CatBoostClassifier
from sklearn.ensemble import ExtraTreesClassifier
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, classification_report, confusion_matrix, f1_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.tree import DecisionTreeClassifier

from kanduwatch.common import MODELS, RESULTS, chance_up, load_panel, meta_inputs, scores

warnings.filterwarnings("ignore")
optuna.logging.set_verbosity(optuna.logging.WARNING)
MODELS.mkdir(exist_ok=True); RESULTS.mkdir(exist_ok=True)
X, F = load_panel()
year, Y, T = X.date.dt.year.values, X.level_tomorrow.values, X.level_today.values
Xf = X[F].astype("float32")
fill = Xf[year <= 2025].median()                 # Extra Trees gets medians for the blank pre-2024 forecasts
Xi = Xf.fillna(fill)
TUNE_YEARS, SEED = (2023, 2024, 2025), 42
TRIALS = {"lightgbm": 25, "catboost": 10, "extra_trees": 10}


def make(name, p):
    if name == "lightgbm":
        return lgb.LGBMClassifier(objective="multiclass", subsample_freq=1, verbose=-1, random_state=SEED, **p)
    if name == "catboost":
        return CatBoostClassifier(loss_function="MultiClass", verbose=0, random_seed=SEED, allow_writing_files=False, **p)
    return ExtraTreesClassifier(n_jobs=-1, random_state=SEED, **p)


def space(name, t):
    if name == "lightgbm":
        return dict(n_estimators=t.suggest_int("n_estimators", 60, 300), learning_rate=t.suggest_float("learning_rate", 0.02, 0.08, log=True),
                    num_leaves=t.suggest_int("num_leaves", 8, 48), min_child_samples=t.suggest_int("min_child_samples", 50, 600),
                    subsample=t.suggest_float("subsample", 0.6, 1.0), colsample_bytree=t.suggest_float("colsample_bytree", 0.3, 0.9),
                    reg_lambda=t.suggest_float("reg_lambda", 0.1, 30, log=True))
    if name == "catboost":
        return dict(iterations=t.suggest_int("iterations", 100, 350), learning_rate=t.suggest_float("learning_rate", 0.03, 0.15, log=True),
                    depth=t.suggest_int("depth", 4, 7), l2_leaf_reg=t.suggest_float("l2_leaf_reg", 1, 20, log=True))
    return dict(n_estimators=150, max_depth=t.suggest_int("max_depth", 10, 20), min_samples_leaf=t.suggest_int("min_samples_leaf", 20, 200, log=True),
                max_features=t.suggest_float("max_features", 0.2, 0.8))


def data(name):
    return Xi if name == "extra_trees" else Xf


def fit_predict(name, p, train, test):
    m = make(name, p).fit(data(name)[train], Y[train])
    return m, m.predict_proba(data(name)[test])


def tune(name):
    def objective(t):
        p, s = space(name, t), []
        for v in TUNE_YEARS:
            a, b = year < v, year == v
            r = scores(fit_predict(name, p, a, b)[1], Y[b], T[b]); s.append((r["up"] + r["amber"]) / 2)
        return float(np.mean(s))
    st = optuna.create_study(direction="maximize", sampler=optuna.samplers.TPESampler(seed=SEED))
    t0 = time.time(); st.optimize(objective, n_trials=TRIALS[name])
    best = st.best_params | ({"n_estimators": 150} if name == "extra_trees" else {})
    first = st.trials[0].value
    print(f"{name}: best {st.best_value:.4f} (first trial {first:.4f}) in {time.time()-t0:.0f}s {best}", flush=True)
    return best, dict(best=st.best_value, first=first, trials=len(st.trials))


cache = RESULTS / "best_params.json"
if cache.exists():
    params, log = json.loads(cache.read_text())["params"], json.loads(cache.read_text())["log"]
else:
    params, log = {}, {}
    for name in TRIALS:
        params[name], log[name] = tune(name)
    cache.write_text(json.dumps(dict(params=params, log=log), indent=2))

# out-of-fold predictions: each year is predicted by models trained only on earlier years
oof = {n: np.full((len(X), 4), np.nan) for n in params}
for v in (2022, 2023, 2024, 2025):
    a, b = year < v, year == v
    for n, p in params.items():
        oof[n][b] = fit_predict(n, p, a, b)[1]
    print("fold", v, {n: {k: round(z, 3) for k, z in scores(oof[n][b], Y[b], T[b]).items()} for n in params}, flush=True)


def new_meta():
    return make_pipeline(StandardScaler(), LogisticRegression(C=0.05, max_iter=3000))


# combine by averaging (soft voting) or by a logistic regression (stacking)? 2026 plays no part in this choice
choice = {"Soft voting": {}, "Stacking": {}}
for v in TUNE_YEARS:
    a, b = (year >= 2022) & (year < v), year == v
    st = new_meta().fit(meta_inputs([oof[n][a] for n in params]), Y[a]).predict_proba(meta_inputs([oof[n][b] for n in params]))
    choice["Stacking"][v] = scores(st, Y[b], T[b])
    choice["Soft voting"][v] = scores(np.mean([oof[n][b] for n in params], 0), Y[b], T[b])
value = {k: float(np.mean([(r["up"] + r["amber"]) / 2 for r in d.values()])) for k, d in choice.items()}
METHOD = max(value, key=value.get)
print("combining method", {k: round(v, 4) for k, v in value.items()}, "->", METHOD, flush=True)

# final models: base models on 2020-2025, meta learner on the out-of-fold predictions
tr, oo, te = year <= 2025, (year >= 2022) & (year <= 2025), year == 2026
meta = new_meta().fit(meta_inputs([oof[n][oo] for n in params]), Y[oo])
bases, pt = {}, {}
for n, p in params.items():
    bases[n], pt[n] = fit_predict(n, p, tr, te)
pred = {"Soft voting": np.mean(list(pt.values()), 0), "Stacking": meta.predict_proba(meta_inputs(list(pt.values()))), "LightGBM": pt["lightgbm"], "CatBoost": pt["catboost"],
        "Extra Trees": pt["extra_trees"]}
lr = make_pipeline(SimpleImputer(strategy="median"), StandardScaler(), LogisticRegression(max_iter=2000)).fit(Xf[tr], Y[tr])
dt = DecisionTreeClassifier(max_depth=6, min_samples_leaf=100, random_state=SEED).fit(Xi[tr], Y[tr])
pred["Logistic regression"], pred["Decision tree"] = lr.predict_proba(Xf[te]), dt.predict_proba(Xi[te])
pred["Same as today"] = np.eye(4)[T[te]]

yt, tt, days = Y[te], T[te], X.date.values[te]
groups = [np.where(days == d)[0] for d in np.unique(days)]
rng = np.random.default_rng(0)
boot = [np.concatenate([groups[i] for i in rng.integers(0, len(groups), len(groups))]) for _ in range(500)]


def ap_pair(p, i):
    up = yt[i] > tt[i]; am = yt[i] >= 2
    if p is None:                                 # "same as today": rank by today's level
        return average_precision_score(up, np.zeros(len(i))), average_precision_score(am, tt[i])
    return average_precision_score(up, chance_up(p[i], tt[i])), average_precision_score(am, p[i][:, 2:].sum(1))


bs = {k: np.array([ap_pair(None if k == "Same as today" else pred[k], i) for i in boot]) for k in (METHOD, "Logistic regression", "Same as today")}
table = {}
for k, p in pred.items():
    s = ap_pair(None if k == "Same as today" else p, np.arange(len(yt))); hard = p.argmax(1)
    table[k] = dict(ap_up=float(s[0]), ap_amber=float(s[1]), macro_f1=f1_score(yt, hard, average="macro"), accuracy=float((hard == yt).mean()))
main = pred[METHOD]; pu = chance_up(main, tt); up = yt > tt
ci = lambda v: [float(z) for z in np.percentile(v, [2.5, 97.5])]
o_ens = np.mean([oof[n][oo] for n in params], 0) if METHOD == "Soft voting" else meta.predict_proba(meta_inputs([oof[n][oo] for n in params]))
cut = {"Raised": float(np.quantile(chance_up(o_ens, T[oo]), 0.95)), "High": float(np.quantile(chance_up(o_ens, T[oo]), 0.98))}
flag = {k: dict(threshold=c, share=float((pu >= c).mean()), precision=float(up[pu >= c].mean()), recall=float(up[pu >= c].sum() / up.sum())) for k, c in cut.items()}
group = {"Today's warning and recent history": F[F.index("level_today"):F.index("days_in_warning") + 1], "Warnings in other divisions": ["district_mean_level", "national_mean_level", "national_change", "bulletin_today"],
         "Rain that has already fallen": [c for c in F if c.startswith("rain")] + ["wetness", "district_rain", "national_rain"], "Rain forecast for tomorrow": [c for c in F if c.startswith("fc_")], "Season": ["doy_sin", "doy_cos"], "Place": ["lat", "lon"]}


def ensemble(x):
    ps = [bases[n].predict_proba(x.fillna(fill) if n == "extra_trees" else x) for n in params]
    return np.mean(ps, 0) if METHOD == "Soft voting" else meta.predict_proba(meta_inputs(ps))


importance, xt = {}, Xf[te].reset_index(drop=True)      # how much the score falls when one group of inputs is shuffled
for g, cols in group.items():
    drop = []
    for r in range(3):
        z = xt.copy(); z[cols] = xt[cols].values[np.random.default_rng(r).permutation(len(xt))]
        drop.append(table[METHOD]["ap_up"] - scores(ensemble(z), yt, tt)["up"])
    importance[g] = float(np.mean(drop))
res = dict(test_rows=int(te.sum()), test_days=len(groups), escalations=int(up.sum()), escalation_days=int(len(np.unique(days[up]))), base_up=float(up.mean()), base_amber=float((yt >= 2).mean()),
           method=METHOD, table=table, combining=dict(value=value, by_year=choice), tuning=log, flags=flag, importance=importance,
           ci=dict(up=ci(bs[METHOD][:, 0]), amber=ci(bs[METHOD][:, 1]),
                   minus_logistic_up=ci(bs[METHOD][:, 0] - bs["Logistic regression"][:, 0]),
                   minus_logistic_amber=ci(bs[METHOD][:, 1] - bs["Logistic regression"][:, 1]),
                   minus_today_amber=ci(bs[METHOD][:, 1] - bs["Same as today"][:, 1])),
           confusion=confusion_matrix(yt, main.argmax(1)).tolist(), report=classification_report(yt, main.argmax(1), output_dict=True, zero_division=0))
(RESULTS / "metrics.json").write_text(json.dumps(res, indent=2))
out = X.loc[te, ["date", "district", "dsd", "level_today", "level_tomorrow"]].copy()
for i in range(4):
    out[f"p{i}"] = main[:, i].round(5)
out["p_up"] = pu.round(5); out.to_csv(RESULTS / "test_predictions_2026.csv.gz", index=False)
joblib.dump(dict(bases=bases, meta=meta if METHOD == "Stacking" else None, fill=fill.to_dict()), MODELS / "ensemble.joblib", compress=("xz", 3))
(MODELS / "model_info.json").write_text(json.dumps(dict(features=F, method=METHOD, trained_on="2020-01-30 to 2025-12-31", params=params, high_risk=cut["High"], watch=cut["Raised"]), indent=2))
print(pd.DataFrame(table).T.round(3)); print("CI", {k: np.round(v, 3).tolist() for k, v in res["ci"].items()}); print("flags", flag, "importance", importance)
print("model size MB", round((MODELS / "ensemble.joblib").stat().st_size / 1e6, 1))
