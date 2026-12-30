"""The web server."""
import pytest

RATNAPURA = "RATNAPURA|RATNAPURA"


def test_page_and_files_load(client):
    for path in ("/", "/css/style.css", "/js/main.js", "/js/scene.js", "/js/land.js", "/js/weather.js", "/vendor/three.module.js", "/data/terrain.bin"):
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
