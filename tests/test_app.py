"""The web server."""
import pytest

RATNAPURA = "RATNAPURA|RATNAPURA"


def test_page_and_files_load(client):
    for path in ("/", "/css/style.css", "/js/main.js", "/js/util.js", "/js/charts.js", "/js/sections.js", "/js/scene.js", "/js/land.js", "/js/weather.js", "/vendor/three.module.js", "/data/terrain.bin"):
        assert client.get(path).status_code == 200, path
    assert client.get("/../app.py").status_code == 404


def test_year(client):
    y = client.get("/api/year").json()
    assert len(y["divisions"]) == 108
    assert len(y["up"]) == 108 * len(y["days"])


def test_forecast_adds_up(client):
    r = client.get("/api/explain", params=dict(day="2026-10-22", division=RATNAPURA)).json()
    assert sum(r["p"]) == pytest.approx(1, abs=0.001)
    assert r["up"] == pytest.approx(sum(r["p"][r["level"] + 1:]), abs=0.001)
    assert r["up"] == pytest.approx(0.741, abs=0.005)


def test_what_if_less_rain_lowers_the_chance(client):
    q = dict(day="2026-10-22", division=RATNAPURA, level=0)
    wet, dry = (client.post("/api/predict", json=dict(q, rain=mm, forecast=mm)).json()["up"] for mm in (100, 0))
    assert dry < wet


@pytest.mark.parametrize("change, code", [(dict(rain=-5), 422), (dict(level=7), 422), (dict(day="2025-01-01"), 422), (dict(division="NOWHERE"), 404)])
def test_wrong_input_is_refused(client, change, code):
    q = dict(day="2026-10-22", division=RATNAPURA, level=0, rain=10, forecast=10)
    assert client.post("/api/predict", json=dict(q, **change)).status_code == code


@pytest.mark.parametrize("day, division", [("2026-10-22", RATNAPURA), ("2026-01-01", RATNAPURA), ("2026-05-14", "NUWARA ELIYA|WALAPANE")])
def test_reasons_add_up_to_the_forecast(client, day, division):
    r = client.get("/api/explain", params=dict(day=day, division=division)).json()
    assert r["base"] * 100 + sum(x["points"] for x in r["reasons"]) == pytest.approx(r["up"] * 100, abs=0.3)
    assert sum(m["up"] for m in r["models"]) / 3 == pytest.approx(r["up"], abs=0.001)
    assert len(r["history"]["rain"]) == len(r["history"]["level"]) == 30


def test_rain_grid_matches_what_if(client):
    q = dict(day="2026-10-22", division=RATNAPURA)
    g = client.get("/api/rain-grid", params=q).json()
    one = client.post("/api/predict", json=dict(q, level=g["level"], rain=g["mm"][2], forecast=g["mm"][6])).json()
    assert g["up"][6][2] / 1000 == pytest.approx(one["up"], abs=0.001)
    assert client.get("/api/rain-grid", params=dict(q, division="NOWHERE")).status_code == 404


def test_visitor_can_send_the_rain(client, monkeypatch):
    """When the rain service refuses the server, the page reads the rain and sends it. Bulletins are not downloaded here."""
    import requests

    import colluvia.live as live
    from app import service

    def stored(t, today):
        days = live.pd.date_range(today - live.pd.Timedelta(days=400), today)
        return *(t[k].reindex(days).fillna(0).astype(int) for k in ("W", "bulletin")), 0
    monkeypatch.setattr(live, "live_warnings", stored)
    monkeypatch.setattr(service, "live", {})
    monkeypatch.setattr(service, "bulletins", None)
    refused = requests.Response()
    refused.status_code = 429
    monkeypatch.setattr(live.requests, "get", lambda *a, **k: refused)
    r = client.get("/api/live")
    assert r.status_code == 503 and len(r.json()["rain_urls"]) == 2
    hours = 24 * (int(r.json()["rain_urls"][0].split("past_days=")[1].split("&")[0]) + 2)
    dry, wet = (client.post("/api/live", json=dict(hourly=[[mm] * hours] * 108)).json() for mm in (0, 4))
    assert sum(wet["up"]) > sum(dry["up"])
    assert wet["key"] != dry["key"]                              # one visitor's rain is never shown to another
    assert client.get("/api/explain", params=dict(day=wet["key"], division=RATNAPURA)).json()["rain"] == pytest.approx(96)
    assert client.get("/api/explain", params=dict(day="live-000000000000", division=RATNAPURA)).status_code == 409
    assert client.post("/api/live", json=dict(hourly=[[0] * 5] * 3)).status_code == 422
    assert client.post("/api/live", json=dict(hourly=[[-1] * hours] * 108)).status_code == 422
