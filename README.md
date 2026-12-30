# KanduWatch LK

**Will the official landslide warning for a Sri Lankan division go up tomorrow?**

KanduWatch learns from seven years of official landslide bulletins and rainfall. For each of 108 Divisional Secretariat (DS) divisions, it gives the chance of every warning level for the next day: none, Yellow, Amber or Red. The forecasts are shown on an interactive 3D map of the hill country.

Individual project for CM4371 Machine Learning and Pattern Recognition, University of Moratuwa.

> [!WARNING]
> This is a student project, not an official warning. Always follow NBRO and the Disaster Management Centre. In danger, call **117**.

![KanduWatch showing the forecasts for 22 October 2026 on a 3D map](docs/images/app-night.jpg)

## Contents

- [Quick start](#quick-start)
- [What the app does](#what-the-app-does)
- [Dataset](#dataset)
- [Model and results](#model-and-results)
- [How it works](#how-it-works)
- [Project structure](#project-structure)
- [Rebuild everything](#rebuild-everything)
- [Tests](#tests)
- [Limitations](#limitations)
- [Sources and credits](#sources-and-credits)

## Quick start

You need Python 3.12 or newer. The trained model and the data are included.

```bash
git clone https://github.com/LalanaGurusinghe/kanduwatch-lk.git
cd kanduwatch-lk
python3 -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python app.py
```

The app opens at **http://localhost:8000**. Press `Ctrl + C` in the terminal to stop it.

If Ubuntu says that `venv` is missing, run `sudo apt install python3-venv` first.

**Deployment:** local. All of 2026 works without internet. Only "Get today's forecast" needs a connection.

## What the app does

| Part | What you can do |
|---|---|
| **3D map** | See every division on real terrain. Column height is the chance of the warning going up, the disc is today's official level, and a ring marks a warning that really went up the next day. Rain and clouds follow that day's rainfall. |
| **Forecast** | Pick a division to see the chance of each level, what moved the chance, and what really happened. |
| **What if?** | Set today's level, today's rain and tomorrow's forecast rain. The prediction updates as you move the sliders. |
| **Timeline** | Move to any day of 2026, or play the whole year. |
| **Today's forecast** | Read the newest bulletins and current rain, then forecast tomorrow. |

It has day and night looks, works with a keyboard and on phones, and still gives forecasts in a browser without 3D support.

| What if? | Test results |
|---|---|
| ![What if screen with rain sliders](docs/images/what-if.jpg) | ![Test results compared with simpler methods](docs/images/results.jpg) |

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

The server gives the page its data through four addresses:

| Address | Returns |
|---|---|
| `GET /api/year` | Forecasts for every division and day of 2026 |
| `GET /api/explain?day=…&division=…` | One forecast with its reasons |
| `POST /api/predict` | A "what if" forecast from the user's own values |
| `GET /api/live` | Forecasts for tomorrow from the newest data |

While the app is running, you can try them at http://localhost:8000/docs (needs internet).

## Project structure

```text
kanduwatch-lk/
├── app.py                  Starts the web app
├── kanduwatch/             Code shared by the app and the training
│   ├── common.py           Folders, the ensemble and the scores
│   ├── tables.py           Loads warnings, rain and forecasts by day
│   ├── features.py         Builds the 31 inputs
│   ├── live.py             Gets today's bulletins and rain
│   └── service.py          Answers everything the web page asks for
├── pipeline/               Builds the dataset and trains the models, steps 1 to 7
├── web/                    The web page: HTML, CSS and JavaScript
│   ├── js/                 main (page), scene, land and weather (3D map)
│   ├── css/  fonts/
│   ├── data/               Terrain for the 3D map
│   └── vendor/             Three.js, included so the app works offline
├── data/
│   ├── README.md           Data card
│   └── processed/          The published dataset
├── models/                 The trained ensemble
├── results/                Test scores, tuned settings and 2026 predictions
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

Step 6 reuses the tuned settings in `results/best_params.json`. Delete that file to tune again (about 20 minutes).

New bulletins may have been posted since, so step 1 can find more than 889. On the same data, a rerun gives the same scores, apart from changes of about 0.001 in the logistic regression baseline.

## Tests

```bash
pip install -r requirements-dev.txt
python -m pytest
```

They check the dataset against a news report, that no input uses information from the future, and that the app gives correct answers and refuses wrong input.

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
- **AI assistance:** Claude (Anthropic), for coding and documentation

Made by [Lalana Gurusinghe](https://github.com/LalanaGurusinghe), Faculty of Information Technology, University of Moratuwa.
