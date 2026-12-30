# KanduWatch LK

Will the official landslide warning for a Sri Lankan Divisional Secretariat (DS) division go up tomorrow?

KanduWatch learns from seven years of official landslide bulletins and rainfall, and gives the chance of each warning level (none, Yellow, Amber, Red) for the next day in 108 divisions. Individual project for CM4371 Machine Learning and Pattern Recognition, University of Moratuwa.

> Student project, not an official warning. Always follow NBRO and the Disaster Management Centre (hotline 117).

![The app](docs/app.png)

## Dataset

The dataset is published in this repository: [data/processed](data/processed). Its data card is [data/README.md](data/README.md).

## Results on 2026

Trained on 2020 to 2025. Scores are average precision, higher is better.

| Model | Warning goes up tomorrow | Amber or Red tomorrow |
|---|---|---|
| **Soft voting: LightGBM + CatBoost + Extra Trees** | **0.228** | **0.676** |
| Logistic regression (baseline) | 0.122 | 0.657 |
| Decision tree (baseline) | 0.087 | 0.649 |
| Same level as today (baseline) | 0.019 | 0.539 |

All scores are in [results/metrics.json](results/metrics.json).

## Run the app

Needs Python 3.12 or newer. The trained model is included.

```bash
git clone https://github.com/LalanaGurusinghe/kanduwatch-lk.git
cd kanduwatch-lk
python3 -m venv .venv         # Ubuntu may first need: sudo apt install python3-venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python app.py
```

The app opens at http://localhost:8000. It is deployed locally. Everything from 2026 works offline; "Get today's forecast" needs internet.

## The app

- A 3D model of the hill country, built from real elevation data. Column height is the chance of the warning going up, the disc is today's official level, and a pulsing ring marks a warning that really went up the next day. Rain and clouds follow that day's rainfall. A glass gauge around the chosen division shows its chance against 100%.
- Forecast: the chance for each level, what really happened, and what moved the chance.
- What if: set today's level, today's rain and tomorrow's forecast, and the model answers at once.
- A timeline that plays the whole of 2026.
- Day and night looks, and a picture quality setting that lowers itself on slow computers.
- Works with a keyboard and on phones, follows the reduced-motion and reduced-transparency settings, and still gives forecasts if the browser has no 3D support.

`app.py` is a FastAPI server. The page in `web/` is plain HTML, CSS and JavaScript with Three.js, all included, so nothing needs building.

## Rebuild everything

Run from the repository folder, in this order:

| Script | What it does |
|---|---|
| `python src/01_scrape_dmc.py landslide` | Downloads the bulletins (about 720 MB of PDFs) |
| `python src/02_get_reference.py` | Gets DS division names and coordinates |
| `python src/03_parse_landslide.py` | Reads the PDF tables into rows |
| `python src/04_get_rainfall.py` | Gets rainfall and day-ahead forecasts (about 20 minutes) |
| `python src/05_build_panel.py` | Builds the model table |
| `python src/06_train_model.py` | Tunes, trains and tests the models |
| `python src/07_build_terrain.py` | Builds the elevation grid for the 3D map |

Script 06 reuses the tuned settings in `results/best_params.json`. Delete that file to tune again (about 20 minutes).

The `src/kw_*.py` files hold code shared by training and the app.

## Sources

- Landslide early-warning bulletins: National Building Research Organisation, published by the [Disaster Management Centre](https://www.dmc.gov.lk)
- Rainfall and forecasts: [Open-Meteo](https://open-meteo.com), CC BY 4.0
- Division and district boundaries: Irrigation Department public ArcGIS layers
- Terrain: NASA SRTM elevation, through [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/)
- [Three.js](https://threejs.org), MIT licence; Gemunu Libre and Anek Latin fonts, SIL Open Font Licence
