# <img src="web/icon.svg" width="40" alt=""> Colluvia

**Will the official landslide warning for a Sri Lankan division go up tomorrow?** [Open the live app](https://colluvia.onrender.com)

Colluvia learns from seven years of official landslide bulletins and rainfall. For each of 108 Divisional Secretariat (DS) divisions, it gives the chance of every warning level for the next day: none, Yellow, Amber or Red. The forecasts are shown on an interactive 3D map of the hill country.

The name comes from *colluvium*, the loose soil and rock that rain and gravity carry down a slope.

Individual project for CM4371 Machine Learning and Pattern Recognition, University of Moratuwa.

> [!WARNING]
> This is a student project, not an official warning. Always follow NBRO and the Disaster Management Centre. In danger, call **117**.

![Colluvia showing the forecasts for 22 October 2026 on a 3D map](docs/images/app-night.jpg)

## Contents

- [Quick start](#quick-start)
- [Live app](#live-app)
- [What the app does](#what-the-app-does)
- [Dataset](#dataset)
- [Model and results](#model-and-results)
- [Explaining the forecasts](#explaining-the-forecasts)
- [How it works](#how-it-works)
- [Project structure](#project-structure)
- [Rebuild everything](#rebuild-everything)
- [Tests](#tests)
- [Limitations](#limitations)
- [Sources and credits](#sources-and-credits)

## Quick start

You need Python 3.12 or newer. The trained model and the data are included.

```bash
git clone https://github.com/LalanaGurusinghe/colluvia.git
cd colluvia
python3 -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python app.py
```

The app opens at **http://localhost:8000**. Press `Ctrl + C` in the terminal to stop it.

If Ubuntu says that `venv` is missing, run `sudo apt install python3-venv` first.

## Live app

**https://colluvia.onrender.com**

It runs on Render's free plan. After 15 quiet minutes it sleeps, so the first visit can take a minute. "Get today's forecast" reads the DMC website and Open-Meteo. Open-Meteo limits shared servers, so when it refuses Render, the visitor's browser reads the rain and sends it to the app.

On your own computer, all of 2026 works without internet. Only "Get today's forecast" needs a connection.

<details>
<summary>Settings used on Render</summary>

| Setting | Value |
|---|---|
| Build command | `pip install -r requirements.txt` |
| Start command | `uvicorn app:app --host 0.0.0.0 --port $PORT` |
| Environment variable | `PYTHON_VERSION` = `3.13.18` |

</details>

## What the app does

| Part | What you can do |
|---|---|
| **3D map** | See every division on real terrain. Column height is the chance of the warning going up, the disc is today's official level, and a ring marks a warning that really went up the next day. Rain and clouds follow that day's rainfall. |
| **Forecast** | Pick a division to see the chance of each level, the reasons behind it, and what really happened. |
| **What if?** | Set today's level, today's rain and tomorrow's forecast rain. The prediction updates as you move the sliders. |
| **Timeline** | Move to any day of 2026, or play the whole year. |
| **Today's forecast** | Read the newest bulletins and current rain, then forecast tomorrow. |
| **Why?** | See the reasons add up to the forecast, how other rainfall would change it, whether the three models agree, and which inputs matter most. |
| **How good is it?** | Move the alert level and watch the caught warnings and false alarms change. Check the percentages, the mixed-up levels and every other method. |
| **How it works** | Follow the chosen division from its bulletins and rain to its final percentage. |

It has day and night looks, works with a keyboard and on phones, and still gives forecasts in a browser without 3D support.

| Why? | How good is it? |
|---|---|
| ![Reasons that add up to a 74 percent forecast for Ratnapura](docs/images/why.jpg) | ![Alert level slider with caught warnings and false alarms](docs/images/results.jpg) |
| **What matters most** | **What if?** |
| ![Effect of the 12 strongest inputs on 400 forecasts](docs/images/what-matters.jpg) | ![What if screen with rain sliders](docs/images/what-if.jpg) |

## Dataset

**[Open the published dataset](data/processed)** and its **[data card](data/README.md)**, which describes every column.

I built it for this project from Sri Lankan sources, collected on 30 December 2026.

| | |
|---|---|
| Bulletins downloaded | 889, of which 772 had a readable table |
| Warning records | 22,536, from October 2018 to December 2026 |
| Table used for modelling | 272,484 rows: 108 divisions, one row per day |
| Inputs | 31: warning history, rain so far, forecast rain, season and place |
| Target | `level_tomorrow`: 0 none, 1 Yellow, 2 Amber, 3 Red |

## Model and results

The final model is a **soft voting ensemble**: LightGBM, CatBoost and Extra Trees each give a probability for every level, and the three are averaged. The settings were tuned with Optuna, always training on earlier years and scoring on later ones.

The models were trained on 2020 to 2025 and tested on 2026. Scores are average precision, where higher is better.

| Model | Warning goes up tomorrow | Amber or Red tomorrow |
|---|---|---|
| **Soft voting (final)** | **0.228** | **0.676** |
| CatBoost alone | 0.232 | 0.683 |
| LightGBM alone | 0.224 | 0.665 |
| Extra Trees alone | 0.166 | 0.664 |
| Logistic regression (baseline) | 0.122 | 0.657 |
| Decision tree (baseline) | 0.087 | 0.649 |
| Same level as today (baseline) | 0.019 | 0.539 |

CatBoost alone did as well on 2026. The ensemble was kept because it scored best on 2023 to 2025, and the test year was not used to choose.

The app's "High" chance label caught 43% of the real increases, and about 15% of those labels were right. Use it as a guide to where to look first, not as an alarm. All scores are in [results/metrics.json](results/metrics.json).

## Explaining the forecasts

Every forecast is explained with **Shapley values** (SHAP), worked out on the final averaged model.

- **One forecast.** The 31 inputs are put into five groups. All 32 combinations of the groups are tried against 60 ordinary days from 2024 and 2025, so the values are exact for those days. The ordinary chance plus the five values equals the forecast.
- **The whole year.** Each input gets its own value for 400 forecasts from 2026, half of them with a raised chance. These values are estimated by adding the inputs in 96 random orders.

I checked the group values against all 120 possible orders, and the single inputs against the `shap` library (correlation above 0.99 on two forecasts). The first check is in [tests/test_explain.py](tests/test_explain.py).

The values explain how the model reasons. They don't prove what causes a landslide or a warning.

## How it works

```mermaid
flowchart LR
    A[NBRO bulletins<br>on the DMC website] --> C[One row per<br>division per day]
    B[Rain and forecasts<br>from Open-Meteo] --> C
    C --> D[LightGBM]
    C --> E[CatBoost]
    C --> F[Extra Trees]
    D --> G[Average]
    E --> G
    F --> G
    G --> H[FastAPI server]
    H --> I[3D map in<br>the browser]
```

The server gives the page its data through six addresses:

| Address | Returns |
|---|---|
| `GET /api/year` | Forecasts for every division and day of 2026 |
| `GET /api/explain?day=…&division=…` | One forecast with its reasons, each model's answer and the last 30 days |
| `GET /api/rain-grid?day=…&division=…` | The chance for 81 mixes of rain today and tomorrow |
| `POST /api/predict` | A "what if" forecast from the user's own values |
| `GET /api/live` | Forecasts for tomorrow from the newest data |
| `POST /api/live` | The same, with rain that the visitor's browser read |

While the app is running, you can try them at http://localhost:8000/docs (needs internet).

## Project structure

```text
colluvia/
├── app.py                  Starts the web app
├── colluvia/               Code shared by the app and the training
│   ├── common.py           Folders, the ensemble and the scores
│   ├── tables.py           Loads warnings, rain and forecasts by day
│   ├── features.py         Builds the 31 inputs
│   ├── explain.py          Works out the Shapley values
│   ├── live.py             Gets today's bulletins and rain
│   └── service.py          Answers everything the web page asks for
├── pipeline/               Builds the dataset and trains the models, steps 1 to 8
├── web/                    The web page: HTML, CSS and JavaScript
│   ├── js/                 main (page), sections and charts, scene, land and weather (3D map)
│   ├── css/  fonts/
│   ├── data/               Terrain for the 3D map
│   └── vendor/             Three.js, included so the app works offline
├── data/
│   ├── README.md           Data card
│   └── processed/          The published dataset
├── models/                 The trained ensemble
├── results/                Test scores, tuned settings, explanations and 2026 predictions
├── tests/                  Automatic checks
├── docs/images/            Screenshots
├── requirements.txt        To run the app and the pipeline
└── requirements-dev.txt    Also to run the tests
```

## Rebuild everything

You don't need this to run the app. To rebuild the data and the models from the original sources, run these from the repository folder, in order:

| Step | Command | What it does |
|---|---|---|
| 1 | `python -m pipeline.step1_scrape_bulletins` | Downloads the bulletins (about 720 MB of PDFs) |
| 2 | `python -m pipeline.step2_get_divisions` | Gets division names, coordinates and district outlines |
| 3 | `python -m pipeline.step3_read_bulletins` | Reads the PDF tables into rows |
| 4 | `python -m pipeline.step4_get_rainfall` | Gets rainfall and day-ahead forecasts (about 20 minutes) |
| 5 | `python -m pipeline.step5_build_panel` | Builds the table used for modelling |
| 6 | `python -m pipeline.step6_train_models` | Trains and tests the models |
| 7 | `python -m pipeline.step7_build_terrain` | Builds the terrain for the 3D map |
| 8 | `python -m pipeline.step8_explain_model` | Works out which inputs matter most (about 1 minute) |

Step 6 reuses the tuned settings in `results/best_params.json`. Delete that file to tune again (about 20 minutes).

New bulletins may have been posted since, so step 1 can find more than 889. On the same data, a rerun gives the same scores, apart from changes of about 0.001 in the logistic regression baseline.

## Tests

```bash
pip install -r requirements-dev.txt
python -m pytest
```

They check the dataset against a news report, that no input uses information from the future, that the reasons add up to the forecast, and that the app gives correct answers and refuses wrong input.

## Limitations

- The model predicts the official warning, not whether a slope will fail.
- A day without a bulletin is treated as "no warning", even if one was never uploaded.
- Rain is modelled on a grid of about 9 km, so very local storms are missed.
- Most "High" labels are false alarms.

## Sources and credits

- **Landslide warnings:** National Building Research Organisation (NBRO), published by the [Disaster Management Centre](https://www.dmc.gov.lk)
- **Rainfall and forecasts:** [Open-Meteo](https://open-meteo.com), CC BY 4.0
- **Division and district boundaries:** Irrigation Department public ArcGIS layers
- **Terrain:** NASA SRTM elevation, through [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/)
- **Software:** scikit-learn, LightGBM, CatBoost, Optuna, pandas, pdfplumber, RapidFuzz, FastAPI and [Three.js](https://threejs.org) (MIT)
- **Fonts:** Gemunu Libre and Anek Latin, SIL Open Font Licence
- **Explanations:** Lundberg and Lee, [A Unified Approach to Interpreting Model Predictions](https://arxiv.org/abs/1705.07874), 2017
- **AI assistance:** Claude (Anthropic), for coding and documentation

Made by [Lalana Gurusinghe](https://github.com/LalanaGurusinghe), Faculty of Information Technology, University of Moratuwa.
