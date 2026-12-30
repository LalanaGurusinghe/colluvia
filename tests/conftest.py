import pytest
from fastapi.testclient import TestClient

from kanduwatch.tables import load_tables


@pytest.fixture(scope="session")
def tables():
    return load_tables()


@pytest.fixture(scope="session")
def client():
    from app import app
    return TestClient(app)
