from uuid import UUID

import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def create_job(
    *,
    task_name="demo.echo",
    queue_name="default",
    idempotency_key="queue-api-job",
):
    response = client.post(
        "/api/v1/jobs",
        json={
            "task_name": task_name,
            "queue_name": queue_name,
            "payload": {"message": "Queue API test"},
            "priority": 5,
            "max_attempts": 3,
            "idempotency_key": idempotency_key,
        },
    )

    assert response.status_code == 201
    return response.json()


def test_list_queues_empty_database():
    response = client.get("/api/v1/queues")

    assert response.status_code == 200
    assert response.json() == {
        "items": [],
        "total": 0,
    }


def test_list_queues_includes_queues_created_by_jobs():
    create_job(
        queue_name="emails",
        idempotency_key="queue-list-email",
    )
    create_job(
        queue_name="reports",
        idempotency_key="queue-list-reports",
    )

    response = client.get("/api/v1/queues")

    assert response.status_code == 200

    data = response.json()

    assert data["total"] == 2
    assert {
        item["queue_name"] for item in data["items"]
    } == {"emails", "reports"}


def test_list_queues_returns_sorted_results():
    create_job(
        queue_name="zebra",
        idempotency_key="queue-sort-z",
    )
    create_job(
        queue_name="alpha",
        idempotency_key="queue-sort-a",
    )

    response = client.get("/api/v1/queues")

    assert response.status_code == 200

    names = [
        item["queue_name"]
        for item in response.json()["items"]
    ]

    assert names == ["alpha", "zebra"]


def test_list_queues_includes_empty_persisted_queue():
    pause_response = client.post(
        "/api/v1/queues/empty-queue/pause"
    )

    assert pause_response.status_code == 200

    response = client.get("/api/v1/queues")

    assert response.status_code == 200

    queue = next(
        item
        for item in response.json()["items"]
        if item["queue_name"] == "empty-queue"
    )

    assert queue["total_jobs"] == 0
    assert queue["queue_depth"] == 0
    assert queue["is_paused"] is True


def test_get_queue_summary():
    create_job(
        queue_name="emails",
        idempotency_key="queue-summary-email",
    )

    response = client.get("/api/v1/queues/emails")

    assert response.status_code == 200

    data = response.json()

    assert data["queue_name"] == "emails"
    assert data["total_jobs"] == 1
    assert data["pending_jobs"] == 1
    assert data["is_paused"] is False


def test_get_nonexistent_queue_returns_404():
    response = client.get(
        "/api/v1/queues/nonexistent-queue"
    )

    assert response.status_code == 404


def test_get_queue_summary_does_not_create_missing_queue():
    response = client.get(
        "/api/v1/queues/missing-queue"
    )

    assert response.status_code == 404

    queues_response = client.get("/api/v1/queues")

    assert queues_response.json()["total"] == 0


def test_list_queue_jobs():
    create_job(
        queue_name="emails",
        idempotency_key="queue-jobs-1",
    )
    create_job(
        queue_name="emails",
        idempotency_key="queue-jobs-2",
    )
    create_job(
        queue_name="reports",
        idempotency_key="queue-jobs-3",
    )

    response = client.get(
        "/api/v1/queues/emails/jobs"
    )

    assert response.status_code == 200

    data = response.json()

    assert data["total"] == 2
    assert len(data["items"]) == 2
    assert all(
        item["queue_name"] == "emails"
        for item in data["items"]
    )


def test_list_queue_jobs_filters_by_status():
    first = create_job(
        queue_name="emails",
        idempotency_key="queue-status-1",
    )
    second = create_job(
        queue_name="emails",
        idempotency_key="queue-status-2",
    )

    from app.models.job import Job
    from tests.db_utils import TestingSessionLocal

    with TestingSessionLocal() as db:
        job = db.get(Job, UUID(first["id"]))
        assert job is not None
        job.status = "completed"
        db.commit()

    response = client.get(
        "/api/v1/queues/emails/jobs",
        params={"status": "completed"},
    )

    assert response.status_code == 200

    data = response.json()

    assert data["total"] == 1
    assert data["items"][0]["id"] == first["id"]
    assert data["items"][0]["status"] == "completed"

    assert second["id"] != first["id"]


def test_list_queue_jobs_normalizes_status():
    job = create_job(
        queue_name="emails",
        idempotency_key="queue-status-normalize",
    )

    response = client.get(
        "/api/v1/queues/emails/jobs",
        params={"status": " PENDING "},
    )

    assert response.status_code == 200
    assert response.json()["total"] == 1
    assert response.json()["items"][0]["id"] == job["id"]


def test_list_queue_jobs_pagination():
    for index in range(5):
        create_job(
            queue_name="emails",
            idempotency_key=f"queue-page-{index}",
        )

    response = client.get(
        "/api/v1/queues/emails/jobs",
        params={"limit": 2, "offset": 1},
    )

    assert response.status_code == 200

    data = response.json()

    assert data["total"] == 5
    assert data["limit"] == 2
    assert data["offset"] == 1
    assert len(data["items"]) == 2


def test_list_jobs_for_nonexistent_queue_returns_404():
    response = client.get(
        "/api/v1/queues/missing-queue/jobs"
    )

    assert response.status_code == 404


def test_invalid_queue_job_status_returns_422():
    create_job(
        queue_name="emails",
        idempotency_key="queue-invalid-status",
    )

    response = client.get(
        "/api/v1/queues/emails/jobs",
        params={"status": "unknown"},
    )

    assert response.status_code == 422


def test_pause_queue():
    response = client.post(
        "/api/v1/queues/emails/pause"
    )

    assert response.status_code == 200

    data = response.json()

    assert data["queue_name"] == "emails"
    assert data["is_paused"] is True
    assert "paused" in data["message"].lower()


def test_resume_queue():
    client.post("/api/v1/queues/emails/pause")

    response = client.post(
        "/api/v1/queues/emails/resume"
    )

    assert response.status_code == 200

    data = response.json()

    assert data["queue_name"] == "emails"
    assert data["is_paused"] is False
    assert "resumed" in data["message"].lower()


def test_pause_queue_is_idempotent():
    first = client.post(
        "/api/v1/queues/emails/pause"
    )
    second = client.post(
        "/api/v1/queues/emails/pause"
    )

    assert first.status_code == 200
    assert second.status_code == 200
    assert second.json()["is_paused"] is True

    summary = client.get(
        "/api/v1/queues/emails"
    )

    assert summary.json()["is_paused"] is True


def test_resume_queue_is_idempotent():
    client.post("/api/v1/queues/emails/pause")

    first = client.post(
        "/api/v1/queues/emails/resume"
    )
    second = client.post(
        "/api/v1/queues/emails/resume"
    )

    assert first.status_code == 200
    assert second.status_code == 200
    assert second.json()["is_paused"] is False


@pytest.mark.parametrize(
    "params",
    [
        {"limit": 0},
        {"limit": 101},
        {"offset": -1},
        {"status": ""},
    ],
)
def test_queue_jobs_reject_invalid_query_parameters(params):
    create_job(
        queue_name="emails",
        idempotency_key=f"queue-invalid-{params!s}",
    )

    response = client.get(
        "/api/v1/queues/emails/jobs",
        params=params,
    )

    assert response.status_code == 422
