
from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient

from app.main import app
from app.models.worker import Worker
from tests.db_utils import TestingSessionLocal

client = TestClient(app)


def create_worker(
    *,
    worker_id="worker-api-test",
    hostname="api-test-host",
    process_id=1234,
    status="active",
    heartbeat_at=None,
    current_job_id=None,
    stopped_at=None,
):
    now = datetime.now(UTC)

    worker = Worker(
        worker_id=worker_id,
        hostname=hostname,
        process_id=process_id,
        status=status,
        current_job_id=current_job_id,
        started_at=now - timedelta(minutes=5),
        last_heartbeat_at=heartbeat_at or now,
        stopped_at=stopped_at,
    )

    with TestingSessionLocal() as db:
        db.add(worker)
        db.commit()
        db.refresh(worker)

    return worker


def test_list_workers_empty_database():
    response = client.get("/api/v1/workers")

    assert response.status_code == 200
    assert response.json() == {
        "items": [],
        "total": 0,
        "online": 0,
        "offline": 0,
    }


def test_list_workers_returns_complete_worker_data():
    create_worker(
        worker_id="worker-complete",
        hostname="production-host",
        process_id=4321,
        current_job_id="job-123",
    )

    response = client.get("/api/v1/workers")

    assert response.status_code == 200

    data = response.json()

    assert data["total"] == 1
    assert data["online"] == 1
    assert data["offline"] == 0

    worker = data["items"][0]

    assert worker["worker_id"] == "worker-complete"
    assert worker["hostname"] == "production-host"
    assert worker["process_id"] == 4321
    assert worker["status"] == "active"
    assert worker["is_online"] is True
    assert worker["current_job_id"] == "job-123"
    assert worker["stopped_at"] is None
    assert worker["started_at"] is not None
    assert worker["last_heartbeat_at"] is not None


def test_list_workers_returns_correct_online_offline_counts():
    now = datetime.now(UTC)

    create_worker(
        worker_id="worker-online",
        heartbeat_at=now,
    )
    create_worker(
        worker_id="worker-stale",
        heartbeat_at=now - timedelta(seconds=60),
    )
    create_worker(
        worker_id="worker-stopped",
        status="stopped",
        stopped_at=now,
    )

    response = client.get("/api/v1/workers")

    assert response.status_code == 200

    data = response.json()

    assert data["total"] == 3
    assert data["online"] == 1
    assert data["offline"] == 2

    online_workers = [
        worker["worker_id"]
        for worker in data["items"]
        if worker["is_online"]
    ]

    assert online_workers == ["worker-online"]


def test_list_workers_orders_by_heartbeat_then_worker_id():
    now = datetime.now(UTC)

    create_worker(
        worker_id="worker-b",
        heartbeat_at=now - timedelta(seconds=10),
    )
    create_worker(
        worker_id="worker-c",
        heartbeat_at=now,
    )
    create_worker(
        worker_id="worker-a",
        heartbeat_at=now,
    )

    response = client.get("/api/v1/workers")

    assert response.status_code == 200

    worker_ids = [
        worker["worker_id"]
        for worker in response.json()["items"]
    ]

    assert worker_ids == [
        "worker-a",
        "worker-c",
        "worker-b",
    ]


def test_get_worker_returns_complete_worker_data():
    create_worker(
        worker_id="worker-detail",
        hostname="detail-host",
        process_id=5678,
        current_job_id="job-456",
    )

    response = client.get(
        "/api/v1/workers/worker-detail"
    )

    assert response.status_code == 200

    data = response.json()

    assert data["worker_id"] == "worker-detail"
    assert data["hostname"] == "detail-host"
    assert data["process_id"] == 5678
    assert data["status"] == "active"
    assert data["is_online"] is True
    assert data["current_job_id"] == "job-456"
    assert data["stopped_at"] is None
    assert data["started_at"] is not None
    assert data["last_heartbeat_at"] is not None


def test_get_worker_returns_offline_status_for_stale_worker():
    create_worker(
        worker_id="worker-stale-detail",
        heartbeat_at=datetime.now(UTC) - timedelta(seconds=60),
    )

    response = client.get(
        "/api/v1/workers/worker-stale-detail"
    )

    assert response.status_code == 200

    data = response.json()

    assert data["status"] == "active"
    assert data["is_online"] is False


def test_get_stopped_worker_returns_offline_status():
    create_worker(
        worker_id="worker-stopped-detail",
        status="stopped",
        stopped_at=datetime.now(UTC),
    )

    response = client.get(
        "/api/v1/workers/worker-stopped-detail"
    )

    assert response.status_code == 200

    data = response.json()

    assert data["status"] == "stopped"
    assert data["is_online"] is False
    assert data["current_job_id"] is None
    assert data["stopped_at"] is not None


def test_get_nonexistent_worker_returns_404():
    response = client.get(
        "/api/v1/workers/missing-worker"
    )

    assert response.status_code == 404
    assert response.json()["detail"] == "Worker not found"


def test_get_worker_does_not_create_missing_worker():
    response = client.get(
        "/api/v1/workers/missing-worker"
    )

    assert response.status_code == 404

    list_response = client.get("/api/v1/workers")

    assert list_response.status_code == 200
    assert list_response.json()["total"] == 0
