"""Colluvia. Run:  python app.py   then open http://localhost:8000"""
import threading
import webbrowser
from pathlib import Path

import requests
import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from colluvia.service import Service

HERE = Path(__file__).resolve().parent

app, service = FastAPI(title="Colluvia"), Service()
app.add_middleware(GZipMiddleware, minimum_size=2000)


@app.middleware("http")
async def fresh(request, call_next):
    """Browsers check for a newer page file instead of reusing an old copy after an update."""
    response = await call_next(request)
    response.headers.setdefault("Cache-Control", "no-cache")
    return response


class Question(BaseModel):
    day: str = Field(pattern=r"^(live|2026-\d\d-\d\d)$")
    division: str
    level: int = Field(ge=0, le=3)
    rain: float = Field(ge=0, le=500)
    forecast: float = Field(ge=0, le=500)


def check(day, division):
    if division not in service.keep:
        raise HTTPException(404, "That division is not in the dataset.")
    if day != "live" and day not in service.year()["days"]:
        raise HTTPException(404, "Pick a day from 1 January to 26 December 2026.")


def answer(*a):
    try:
        return service.explain(*a)
    except LookupError as e:
        raise HTTPException(409, str(e))


@app.get("/api/year")
def year():
    return service.year()


@app.get("/api/explain")
def explain(day: str, division: str):
    check(day, division)
    return answer(day, division)


@app.get("/api/rain-grid")
def rain_grid(day: str, division: str):
    """How the chance changes with rain today and rain forecast for tomorrow."""
    check(day, division)
    try:
        return service.rain_grid(day, division)
    except LookupError as e:
        raise HTTPException(409, str(e))


@app.post("/api/predict")
def predict(q: Question):
    """What if: the user sets today's level, today's rain and tomorrow's forecast."""
    check(q.day, q.division)
    return answer(q.day, q.division, dict(level=q.level, rain=q.rain, forecast=q.forecast))


@app.get("/api/live")
def live():
    try:
        return service.load_live()
    except RuntimeError as e:
        print("Live forecast failed:", e, flush=True)
        raise HTTPException(503, "The Disaster Management Centre website did not answer, so today's bulletins could not be read. Try again later. The 2026 forecasts still work.")
    except requests.RequestException as e:
        print("Live forecast failed: Open-Meteo:", getattr(e.response, "status_code", None) or type(e).__name__, flush=True)
        raise HTTPException(503, "The rain service (Open-Meteo) did not answer. It limits how often one address can ask. Try again later. The 2026 forecasts still work.")


app.mount("/", StaticFiles(directory=HERE / "web", html=True), name="web")

if __name__ == "__main__":
    service.year()
    threading.Timer(1.2, lambda: webbrowser.open("http://localhost:8000")).start()
    print("Colluvia is running at http://localhost:8000   (Ctrl + C to stop)")
    uvicorn.run(app, host="127.0.0.1", port=8000, log_level="warning")
