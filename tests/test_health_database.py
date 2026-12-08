from fastapi.testclient import TestClient
from sqlalchemy.exc import SQLAlchemyError

import app.main as main_module

client = TestClient(main_module.app)


class FakeConnection:
    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc_value, traceback):
        return False

    def execute(self, statement):
        return 1


class FakeEngine:
    def connect(self):
        return FakeConnection()


class FailingEngine:
    def connect(self):
        raise SQLAlchemyError("Database unavailable")


def test_database_health_returns_healthy(monkeypatch):
    monkeypatch.setattr(main_module, "engine", FakeEngine())

    response = client.get("/health/database")

    assert response.status_code == 200
    assert response.json() == {
        "status": "healthy",
        "database": "connected",
    }


def test_database_health_returns_503_when_database_fails(monkeypatch):
    monkeypatch.setattr(main_module, "engine", FailingEngine())

    response = client.get("/health/database")

    assert response.status_code == 503
    assert response.json() == {
        "detail": "Database connection unavailable",
    }