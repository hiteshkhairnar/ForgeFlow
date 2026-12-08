
from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.models.job_attempt import JobAttempt
from tests.db_utils import TestingSessionLocal

client = TestClient(app)


def create_history_attempt(
    *,
    task_name="send_test_email",
    queue_name="default",
    worker_id="worker-alpha",
    status="completed",
    attempt_number=1,
    started_at=None,
    finished_at=None,
    result=None,
    error_message=None,
    duration_ms=125,
):
    job_response = client.post(
        "/api/v1/jobs",
        json={
            "task_name": task_name,
            "queue_name": queue_name,
            "payload": {"test": True},
            "priority": 5,
            "max_attempts": 3,
            "idempotency_key": (
                f"history-{task_name}-{queue_name}-{worker_id}-"
                f"{attempt_number}-{datetime.now(UTC).timestamp()}"
            ),
        },
    )

    assert job_response.status_code == 201

    job_id = UUID(job_response.json()["id"])

    attempt = JobAttempt(
        job_id=job_id,
        attempt_number=attempt_number,
        worker_id=worker_id,
        status=status,
        started_at=started_at or datetime.now(UTC),
        finished_at=finished_at,
        result=result,
        error_message=error_message,
        duration_ms=duration_ms,
    )

    with TestingSessionLocal() as db:
        db.add(attempt)
        db.commit()
        db.refresh(attempt)
        attempt_id = str(attempt.id)

    return {
        "id": attempt_id,
        "job_id": str(job_id),
    }


def test_history_empty_database():
    response = client.get("/api/v1/history")

    assert response.status_code == 200

    data = response.json()

    assert data["items"] == []
    assert data["total"] == 0
    assert data["limit"] == 20
    assert data["offset"] == 0


def test_history_returns_attempt_details():
    started = datetime.now(UTC) - timedelta(minutes=2)
    finished = started + timedelta(seconds=5)

    created = create_history_attempt(
        worker_id="worker-details",
        started_at=started,
        finished_at=finished,
        result={"message": "success"},
        duration_ms=5000,
    )

    response = client.get("/api/v1/history")

    assert response.status_code == 200

    data = response.json()

    assert data["total"] == 1

    item = data["items"][0]

    assert item["id"] == created["id"]
    assert item["job_id"] == created["job_id"]
    assert item["task_name"] == "send_test_email"
    assert item["queue_name"] == "default"
    assert item["attempt_number"] == 1
    assert item["worker_id"] == "worker-details"
    assert item["status"] == "completed"
    assert item["finished_at"] is not None
    assert item["result"] == {"message": "success"}
    assert item["error_message"] is None
    assert item["duration_ms"] == 5000


def test_history_returns_failed_attempt_details():
    create_history_attempt(
        status="failed",
        worker_id="worker-failure",
        error_message="Connection timeout",
        duration_ms=2500,
    )

    response = client.get(
        "/api/v1/history",
        params={"status": "failed"},
    )

    assert response.status_code == 200

    item = response.json()["items"][0]

    assert item["status"] == "failed"
    assert item["error_message"] == "Connection timeout"
    assert item["worker_id"] == "worker-failure"


def test_history_filters_by_status():
    create_history_attempt(status="completed")
    create_history_attempt(status="failed")
    create_history_attempt(status="running")

    response = client.get(
        "/api/v1/history",
        params={"status": "completed"},
    )

    assert response.status_code == 200
    assert response.json()["total"] == 1
    assert response.json()["items"][0]["status"] == "completed"


def test_history_normalizes_status_filter():
    create_history_attempt(status="completed")

    response = client.get(
        "/api/v1/history",
        params={"status": " COMPLETED "},
    )

    assert response.status_code == 200
    assert response.json()["total"] == 1


def test_history_filters_by_partial_worker_id():
    create_history_attempt(worker_id="production-worker-01")
    create_history_attempt(worker_id="development-worker-02")

    response = client.get(
        "/api/v1/history",
        params={"worker_id": "PRODUCTION"},
    )

    assert response.status_code == 200
    assert response.json()["total"] == 1
    assert (
        response.json()["items"][0]["worker_id"]
        == "production-worker-01"
    )


def test_history_filters_by_partial_task_name():
    create_history_attempt(task_name="send_customer_email")
    create_history_attempt(task_name="generate_invoice")

    response = client.get(
        "/api/v1/history",
        params={"task_name": "CUSTOMER"},
    )

    assert response.status_code == 200
    assert response.json()["total"] == 1
    assert (
        response.json()["items"][0]["task_name"]
        == "send_customer_email"
    )


def test_history_filters_by_partial_queue_name():
    create_history_attempt(queue_name="priority-emails")
    create_history_attempt(queue_name="background-tasks")

    response = client.get(
        "/api/v1/history",
        params={"queue_name": "PRIORITY"},
    )

    assert response.status_code == 200
    assert response.json()["total"] == 1
    assert (
        response.json()["items"][0]["queue_name"]
        == "priority-emails"
    )


def test_history_combines_multiple_filters():
    create_history_attempt(
        task_name="send_customer_email",
        queue_name="priority",
        worker_id="worker-alpha",
        status="completed",
    )

    create_history_attempt(
        task_name="send_customer_email",
        queue_name="priority",
        worker_id="worker-beta",
        status="failed",
    )

    create_history_attempt(
        task_name="generate_invoice",
        queue_name="background",
        worker_id="worker-alpha",
        status="completed",
    )

    response = client.get(
        "/api/v1/history",
        params={
            "status": "completed",
            "worker_id": "alpha",
            "task_name": "customer",
            "queue_name": "priority",
        },
    )

    assert response.status_code == 200
    assert response.json()["total"] == 1

    item = response.json()["items"][0]

    assert item["worker_id"] == "worker-alpha"
    assert item["status"] == "completed"
    assert item["task_name"] == "send_customer_email"
    assert item["queue_name"] == "priority"


def test_history_pagination():
    base_time = datetime.now(UTC)

    for index in range(5):
        create_history_attempt(
            worker_id=f"worker-{index}",
            started_at=base_time + timedelta(seconds=index),
        )

    response = client.get(
        "/api/v1/history",
        params={"limit": 2, "offset": 1},
    )

    assert response.status_code == 200

    data = response.json()

    assert data["total"] == 5
    assert data["limit"] == 2
    assert data["offset"] == 1
    assert len(data["items"]) == 2


def test_history_uses_newest_first_ordering():
    base_time = datetime.now(UTC)

    create_history_attempt(
        worker_id="older-worker",
        started_at=base_time,
    )

    create_history_attempt(
        worker_id="newer-worker",
        started_at=base_time + timedelta(minutes=1),
    )

    response = client.get("/api/v1/history")

    assert response.status_code == 200

    items = response.json()["items"]

    assert items[0]["worker_id"] == "newer-worker"
    assert items[1]["worker_id"] == "older-worker"


def test_history_started_after_includes_boundary():
    boundary = datetime.now(UTC)

    create_history_attempt(
        worker_id="boundary-worker",
        started_at=boundary,
    )

    response = client.get(
        "/api/v1/history",
        params={"started_after": boundary.isoformat()},
    )

    assert response.status_code == 200
    assert response.json()["total"] == 1


def test_history_started_before_includes_boundary():
    boundary = datetime.now(UTC)

    create_history_attempt(
        worker_id="boundary-worker",
        started_at=boundary,
    )

    response = client.get(
        "/api/v1/history",
        params={"started_before": boundary.isoformat()},
    )

    assert response.status_code == 200
    assert response.json()["total"] == 1


def test_history_filters_between_date_boundaries():
    base_time = datetime.now(UTC)

    create_history_attempt(
        worker_id="before-worker",
        started_at=base_time - timedelta(hours=1),
    )

    create_history_attempt(
        worker_id="inside-worker",
        started_at=base_time,
    )

    create_history_attempt(
        worker_id="after-worker",
        started_at=base_time + timedelta(hours=1),
    )

    response = client.get(
        "/api/v1/history",
        params={
            "started_after": (
                base_time - timedelta(minutes=5)
            ).isoformat(),
            "started_before": (
                base_time + timedelta(minutes=5)
            ).isoformat(),
        },
    )

    assert response.status_code == 200
    assert response.json()["total"] == 1
    assert (
        response.json()["items"][0]["worker_id"]
        == "inside-worker"
    )


def test_history_normalizes_naive_datetime_filters():
    create_history_attempt(started_at=datetime.now(UTC))

    now = datetime.now(UTC).replace(tzinfo=None)

    response = client.get(
        "/api/v1/history",
        params={
            "started_after": (
                now - timedelta(minutes=1)
            ).isoformat(),
            "started_before": (
                now + timedelta(minutes=1)
            ).isoformat(),
        },
    )

    assert response.status_code == 200
    assert response.json()["total"] == 1


def test_history_rejects_invalid_status():
    response = client.get(
        "/api/v1/history",
        params={"status": "unknown"},
    )

    assert response.status_code == 422


def test_history_rejects_reversed_date_range():
    now = datetime.now(UTC)

    response = client.get(
        "/api/v1/history",
        params={
            "started_after": (
                now + timedelta(hours=1)
            ).isoformat(),
            "started_before": now.isoformat(),
        },
    )

    assert response.status_code == 422


@pytest.mark.parametrize(
    "params",
    [
        {"limit": 0},
        {"limit": 101},
        {"offset": -1},
        {"status": ""},
        {"worker_id": ""},
        {"task_name": ""},
        {"queue_name": ""},
    ],
)
def test_history_rejects_invalid_query_parameters(params):
    response = client.get(
        "/api/v1/history",
        params=params,
    )

    assert response.status_code == 422
