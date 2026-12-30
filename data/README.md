# Data card: Sri Lanka landslide warnings by division and day

## Source

| Data | Source | Method |
|---|---|---|
| Warnings | NBRO landslide early-warning bulletins on the [Disaster Management Centre](https://www.dmc.gov.lk) report pages | PDFs scraped and their tables read |
| Rainfall and forecasts | [Open-Meteo](https://open-meteo.com) archive and previous-runs APIs | API |
| Division names, coordinates, district outlines | Irrigation Department public ArcGIS layers | API |

Collected on 30 December 2026.

## Files and number of records

| File in `processed/` | Rows | One row is |
|---|---|---|
| `landslide_warnings_long.csv` | 22,536 | one division named in one bulletin |
| `landslide_reports.csv` | 889 | one bulletin, and whether its table could be read |
| `rainfall_daily.csv.gz` | 279,180 | one division on one day |
| `landslide_panel.csv.gz` | 272,484 | one division on one day, ready for modelling |
| `ds_divisions.csv`, `ds_divisions_full.csv` | 332, 336 | one DS division |
| `districts.geojson` | 25 | one district outline |

Warnings cover 155 divisions in 14 districts, 8 October 2018 to 26 December 2026. The model table covers the 108 divisions warned on at least 20 days before 2025, from 30 January 2020.

## Columns

**`landslide_warnings_long.csv`**: `date`, `time` (as listed by DMC), `file` (PDF name), `district`, `dsd` (DS division), `level` (1 Yellow, 2 Amber, 3 Red).

**`landslide_reports.csv`**: `file`, `date`, `time`, `valid_from`, `update_no`, `status` (`ok`, `empty`, `no_table`, `scanned`), `n` (divisions found).

**`rainfall_daily.csv.gz`**: `district`, `dsd`, `date`, `rain_mm`, `rain_max_hour_mm` (wettest hour), `fc_rain_mm` and `fc_max_hour_mm` (forecast about 24 hours ahead for that date, from 20 January 2024).

**`landslide_panel.csv.gz`**

| Columns | Meaning |
|---|---|
| `date`, `district`, `dsd`, `lat`, `lon` | Day and place |
| `level_today`, `level_lag1` to `level_lag3` | Level today and on the last three days (0 = no warning) |
| `warn_days_7`, `warn_days_30`, `max_level_7`, `days_in_warning` | Recent warning history |
| `district_mean_level`, `national_mean_level`, `national_change`, `bulletin_today` | Warnings elsewhere |
| `rain_1d` to `rain_30d`, `rain_yesterday`, `rain_max_hour`, `wetness` | Rain so far, in mm. `wetness` is a running total that fades by 15% a day |
| `district_rain`, `national_rain` | Average rain today in the district and in all 108 divisions |
| `fc_rain_tomorrow`, `fc_max_hour_tomorrow`, `fc_district_rain`, `fc_national_rain` | Forecast issued today for tomorrow |
| `doy_sin`, `doy_cos` | Time of year |
| `level_tomorrow` | **Target**, 0 to 3 |

## Check

For 15 May 2026, [Ada Derana](https://www.adaderana.lk/news.php?nid=122541) reported 26 Amber and 41 Yellow divisions. The dataset has the same counts.

## Known limitations

- A day without a bulletin is counted as "no warning". A bulletin that was never uploaded looks the same.
- 117 of 889 bulletins could not be read, nearly all from 2018 and 2019.
- The level is the official warning, not a record of landslides that happened.
- Rainfall is modelled on a grid of about 9 km, not measured at a gauge.
- Forecast columns are blank before 20 January 2024.
- About 94% of the model rows are level 0, so accuracy alone is misleading.
- Four newer Nuwara Eliya divisions use approximate town coordinates, and Kothmale East and West are merged.

## Reuse

The original bulletins are © Disaster Management Centre, all rights reserved, and are not copied here. Only the facts read from them are published, for study. Rainfall is from Open-Meteo under CC BY 4.0. Please credit NBRO, DMC and Open-Meteo.
