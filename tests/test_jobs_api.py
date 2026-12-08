
from datetime import UTC
from uuid import UUID

import pytest
from fastapi.testclient import TestClient

from app.main import app
from tests.db_utils import TestingSessionLocal

client = TestClient(app)



def sample_job(idempotency_key="test-job-001"):
    return {
        "task_name": "send_test_email",
        "queue_name": "default",
        "payload": {
            "to": "test@example.com",
            "subject": "Test",
        },
        "priority": 8,
        "max_attempts": 3,
        "idempotency_key": idempotency_key,
    }


def test_create_job():
    response = client.post(
        "/api/v1/jobs",
        json=sample_job(),
    )

    assert response.status_code == 201

    data = response.json()

    assert data["task_name"] == "send_test_email"
    assert data["status"] == "pending"
    assert data["priority"] == 8
    assert data["attempts"] == 0
    assert data["idempotency_key"] == "test-job-001"


def test_list_jobs():
    client.post(
        "/api/v1/jobs",
        json=sample_job(),
    )

    response = client.get("/api/v1/jobs")

    assert response.status_code == 200

    data = response.json()

    assert data["total"] == 1
    assert len(data["items"]) == 1


def test_get_job():
    create_response = client.post(
        "/api/v1/jobs",
        json=sample_job(),
    )

    job_id = create_response.json()["id"]

    response = client.get(f"/api/v1/jobs/{job_id}")

    assert response.status_code == 200
    assert response.json()["id"] == job_id


def test_get_nonexistent_job():
    response = client.get("/api/v1/jobs/00000000-0000-0000-0000-000000000001")

    assert response.status_code == 404


def test_duplicate_idempotency_key():
    first_response = client.post(
        "/api/v1/jobs",
        json=sample_job(),
    )

    second_response = client.post(
        "/api/v1/jobs",
        json=sample_job(),
    )

    assert first_response.status_code == 201
    assert second_response.status_code == 409


def test_invalid_priority():
    payload = sample_job("invalid-priority")
    payload["priority"] = 15

    response = client.post(
        "/api/v1/jobs",
        json=payload,
    )

    assert response.status_code == 422


def test_invalid_max_attempts():
    payload = sample_job("invalid-attempts")
    payload["max_attempts"] = 0

    response = client.post(
        "/api/v1/jobs",
        json=payload,
    )

    assert response.status_code == 422


def test_blank_task_name():
    payload = sample_job("blank-task")
    payload["task_name"] = "   "

    response = client.post(
        "/api/v1/jobs",
        json=payload,
    )

    assert response.status_code == 422


def test_cancel_pending_job():
    create_response = client.post(
        "/api/v1/jobs",
        json=sample_job("cancel-pending"),
    )
    job_id = create_response.json()["id"]

    response = client.post(f"/api/v1/jobs/{job_id}/cancel")

    assert response.status_code == 200
    assert response.json()["status"] == "cancelled"


def test_cannot_cancel_completed_job():
    from app.models import Job

    create_response = client.post(
        "/api/v1/jobs",
        json=sample_job("cancel-completed"),
    )
    job_id = create_response.json()["id"]

    db = TestingSessionLocal()
    try:
        job = db.get(Job, UUID(job_id))
        job.status = "completed"
        db.commit()
    finally:
        db.close()

    response = client.post(f"/api/v1/jobs/{job_id}/cancel")

    assert response.status_code == 409


def test_manual_retry_dead_letter_job():
    from app.models import Job

    create_response = client.post(
        "/api/v1/jobs",
        json=sample_job("manual-retry"),
    )
    job_id = create_response.json()["id"]

    db = TestingSessionLocal()
    try:
        job = db.get(Job, UUID(job_id))
        job.status = "dead_letter"
        job.attempts = 3
        db.commit()
    finally:
        db.close()

    response = client.post(f"/api/v1/jobs/{job_id}/retry")

    assert response.status_code == 200

    data = response.json()
    assert data["status"] == "pending"
    assert data["attempts"] == 3
    assert data["max_attempts"] == 4
    assert data["last_error"] is None


def test_cannot_manually_retry_pending_job():
    create_response = client.post(
        "/api/v1/jobs",
        json=sample_job("retry-pending"),
    )
    job_id = create_response.json()["id"]

    response = client.post(f"/api/v1/jobs/{job_id}/retry")

    assert response.status_code == 409


def test_job_attempts_empty_list():
    create_response = client.post(
        "/api/v1/jobs",
        json=sample_job("attempts-empty"),
    )
    job_id = create_response.json()["id"]

    response = client.get(f"/api/v1/jobs/{job_id}/attempts")

    assert response.status_code == 200
    assert response.json() == []


def test_job_attempts_nonexistent_job():
    response = client.get("/api/v1/jobs/00000000-0000-0000-0000-000000000001/attempts")

    assert response.status_code == 404


def test_job_attempts_returned_in_order():
    from app.models import Job, JobAttempt

    create_response = client.post(
        "/api/v1/jobs",
        json=sample_job("attempts-ordered"),
    )
    job_id = create_response.json()["id"]

    db = TestingSessionLocal()
    try:
        job = db.get(Job, UUID(job_id))

        db.add_all(
            [
                JobAttempt(
                    job_id=job.id,
                    attempt_number=2,
                    worker_id="worker-2",
                    status="failed",
                ),
                JobAttempt(
                    job_id=job.id,
                    attempt_number=1,
                    worker_id="worker-1",
                    status="failed",
                ),
            ]
        )
        db.commit()
    finally:
        db.close()

    response = client.get(f"/api/v1/jobs/{job_id}/attempts")

    assert response.status_code == 200
    data = response.json()

    assert len(data) == 2
    assert data[0]["attempt_number"] == 1
    assert data[1]["attempt_number"] == 2


def test_dead_letter_queue_returns_only_dead_letter_jobs():
    from app.models import Job

    first = client.post(
        "/api/v1/jobs",
        json=sample_job("dead-letter-one"),
    )
    client.post(
        "/api/v1/jobs",
        json=sample_job("pending-one"),
    )

    job_id = UUID(first.json()["id"])

    db = TestingSessionLocal()
    try:
        job = db.get(Job, job_id)
        job.status = "dead_letter"
        db.commit()
    finally:
        db.close()

    response = client.get("/api/v1/jobs/dead-letter")

    assert response.status_code == 200
    data = response.json()
    assert data["total"] == 1
    assert len(data["items"]) == 1
    assert data["items"][0]["id"] == str(job_id)
    assert data["items"][0]["status"] == "dead_letter"


def test_dead_letter_queue_pagination():
    from app.models import Job

    job_ids = []

    for index in range(3):
        response = client.post(
            "/api/v1/jobs",
            json=sample_job(f"dead-letter-page-{index}"),
        )
        job_ids.append(UUID(response.json()["id"]))

    db = TestingSessionLocal()
    try:
        for job_id in job_ids:
            job = db.get(Job, job_id)
            job.status = "dead_letter"

        db.commit()
    finally:
        db.close()

    response = client.get("/api/v1/jobs/dead-letter?limit=2&offset=0")

    assert response.status_code == 200
    data = response.json()
    assert data["total"] == 3
    assert len(data["items"]) == 2
    assert data["limit"] == 2
    assert data["offset"] == 0


def test_dead_letter_queue_empty():
    response = client.get("/api/v1/jobs/dead-letter")

    assert response.status_code == 200
    assert response.json()["total"] == 0
    assert response.json()["items"] == []


def test_job_metrics_empty_database():
    response = client.get("/api/v1/jobs/metrics")

    assert response.status_code == 200

    data = response.json()

    assert data == {
        "total_jobs": 0,
        "jobs_by_status": {},
        "pending_queue_depth": 0,
        "retrying_queue_depth": 0,
        "running_jobs": 0,
        "completed_jobs": 0,
        "dead_letter_jobs": 0,
        "cancelled_jobs": 0,
        "total_attempts": 0,
        "successful_attempts": 0,
        "failed_attempts": 0,
    }


def test_job_metrics_aggregate_job_and_attempt_statuses():
    from app.models import Job, JobAttempt

    job_ids = []

    statuses = [
        "pending",
        "retrying",
        "running",
        "completed",
        "dead_letter",
        "cancelled",
    ]

    for index, job_status in enumerate(statuses):
        create_response = client.post(
            "/api/v1/jobs",
            json=sample_job(f"metrics-job-{index}"),
        )

        assert create_response.status_code == 201
        job_ids.append(UUID(create_response.json()["id"]))

    db = TestingSessionLocal()

    try:
        for job_id, job_status in zip(job_ids, statuses, strict=True):
            job = db.get(Job, job_id)
            job.status = job_status

        db.add_all(
            [
                JobAttempt(
                    job_id=job_ids[0],
                    attempt_number=1,
                    worker_id="worker-1",
                    status="failed",
                ),
                JobAttempt(
                    job_id=job_ids[0],
                    attempt_number=2,
                    worker_id="worker-1",
                    status="failed",
                ),
                JobAttempt(
                    job_id=job_ids[0],
                    attempt_number=3,
                    worker_id="worker-2",
                    status="completed",
                ),
                JobAttempt(
                    job_id=job_ids[3],
                    attempt_number=1,
                    worker_id="worker-3",
                    status="completed",
                ),
            ]
        )

        db.commit()
    finally:
        db.close()

    response = client.get("/api/v1/jobs/metrics")

    assert response.status_code == 200

    data = response.json()

    assert data["total_jobs"] == 6

    assert data["jobs_by_status"] == {
        "pending": 1,
        "retrying": 1,
        "running": 1,
        "completed": 1,
        "dead_letter": 1,
        "cancelled": 1,
    }

    assert data["pending_queue_depth"] == 1
    assert data["retrying_queue_depth"] == 1
    assert data["running_jobs"] == 1
    assert data["completed_jobs"] == 1
    assert data["dead_letter_jobs"] == 1
    assert data["cancelled_jobs"] == 1

    assert data["total_attempts"] == 4
    assert data["successful_attempts"] == 2
    assert data["failed_attempts"] == 2


def test_job_metrics_update_after_status_change():
    from app.models import Job

    create_response = client.post(
        "/api/v1/jobs",
        json=sample_job("metrics-status-change"),
    )

    job_id = UUID(create_response.json()["id"])

    first_response = client.get("/api/v1/jobs/metrics")

    assert first_response.status_code == 200
    assert first_response.json()["pending_queue_depth"] == 1
    assert first_response.json()["completed_jobs"] == 0

    db = TestingSessionLocal()

    try:
        job = db.get(Job, job_id)
        job.status = "completed"
        db.commit()
    finally:
        db.close()

    second_response = client.get("/api/v1/jobs/metrics")

    assert second_response.status_code == 200

    data = second_response.json()

    assert data["pending_queue_depth"] == 0
    assert data["completed_jobs"] == 1
    assert data["total_jobs"] == 1

def test_list_jobs_filters_by_status():
    from app.models import Job

    job_ids = []

    for index in range(3):
        response = client.post(
            "/api/v1/jobs",
            json=sample_job(f"status-filter-{index}"),
        )

        assert response.status_code == 201
        job_ids.append(UUID(response.json()["id"]))

    db = TestingSessionLocal()
    try:
        db.get(Job, job_ids[0]).status = "completed"
        db.get(Job, job_ids[1]).status = "retrying"
        db.commit()
    finally:
        db.close()

    response = client.get(
        "/api/v1/jobs",
        params={"status": " COMPLETED "},
    )

    assert response.status_code == 200

    data = response.json()

    assert data["total"] == 1
    assert len(data["items"]) == 1
    assert data["items"][0]["id"] == str(job_ids[0])
    assert data["items"][0]["status"] == "completed"

def test_list_jobs_filters_by_queue_name():
    client.post(
        "/api/v1/jobs",
        json={
            **sample_job("queue-filter-default"),
            "queue_name": "default",
        },
    )

    client.post(
        "/api/v1/jobs",
        json={
            **sample_job("queue-filter-emails"),
            "queue_name": "emails",
        },
    )

    response = client.get(
        "/api/v1/jobs",
        params={"queue_name": "emails"},
    )

    assert response.status_code == 200

    data = response.json()

    assert data["total"] == 1
    assert len(data["items"]) == 1
    assert data["items"][0]["queue_name"] == "emails"

def test_list_jobs_filters_by_priority():
    client.post(
        "/api/v1/jobs",
        json={
            **sample_job("priority-filter-low"),
            "priority": 2,
        },
    )

    client.post(
        "/api/v1/jobs",
        json={
            **sample_job("priority-filter-high"),
            "priority": 9,
        },
    )

    response = client.get(
        "/api/v1/jobs",
        params={"priority": 9},
    )

    assert response.status_code == 200

    data = response.json()

    assert data["total"] == 1
    assert len(data["items"]) == 1
    assert data["items"][0]["priority"] == 9


def test_list_jobs_filters_by_task_name():
    client.post(
        "/api/v1/jobs",
        json=sample_job("task-filter-email"),
    )
    client.post(
        "/api/v1/jobs",
        json={
            **sample_job("task-filter-report"),
            "task_name": "generate_report",
        },
    )

    response = client.get(
        "/api/v1/jobs",
        params={"task_name": "report"},
    )

    assert response.status_code == 200
    data = response.json()
    assert data["total"] == 1
    assert len(data["items"]) == 1
    assert data["items"][0]["task_name"] == "generate_report"


def test_list_jobs_searches_task_name_queue_name_and_job_id():
    first = client.post(
        "/api/v1/jobs",
        json={
            **sample_job("search-task"),
            "task_name": "process_invoices",
        },
    )
    client.post(
        "/api/v1/jobs",
        json={
            **sample_job("search-queue"),
            "queue_name": "priority_emails",
        },
    )
    third = client.post(
        "/api/v1/jobs",
        json=sample_job("search-id"),
    )

    first_id = first.json()["id"]
    third_id = third.json()["id"]

    for term, expected_id in [
        ("invoices", first_id),
        ("priority_emails", None),
        (third_id.replace("-", "")[:8], third_id),
    ]:
        response = client.get(
            "/api/v1/jobs",
            params={"search": term},
        )

        assert response.status_code == 200
        data = response.json()
        assert data["total"] == 1

        if expected_id is not None:
            assert data["items"][0]["id"] == expected_id
        else:
            assert data["items"][0]["queue_name"] == "priority_emails"


def test_list_jobs_combines_multiple_filters():
    from app.models import Job

    jobs = []

    payloads = [
        {
            **sample_job("combined-match"),
            "task_name": "generate_report",
            "queue_name": "emails",
            "priority": 9,
        },
        {
            **sample_job("combined-wrong-priority"),
            "task_name": "generate_report",
            "queue_name": "emails",
            "priority": 2,
        },
        {
            **sample_job("combined-wrong-queue"),
            "task_name": "generate_report",
            "queue_name": "default",
            "priority": 9,
        },
    ]

    for payload in payloads:
        response = client.post("/api/v1/jobs", json=payload)
        assert response.status_code == 201
        jobs.append(UUID(response.json()["id"]))

    db = TestingSessionLocal()
    try:
        for job_id in jobs:
            db.get(Job, job_id).status = "completed"
        db.commit()
    finally:
        db.close()

    response = client.get(
        "/api/v1/jobs",
        params={
            "status": "completed",
            "queue_name": "emails",
            "priority": 9,
            "task_name": "report",
        },
    )

    assert response.status_code == 200
    data = response.json()
    assert data["total"] == 1
    assert len(data["items"]) == 1
    assert data["items"][0]["id"] == str(jobs[0])


def test_list_jobs_pagination_returns_filtered_total():
    from datetime import datetime, timedelta

    from app.models import Job

    job_ids = []

    for index in range(4):
        response = client.post(
            "/api/v1/jobs",
            json={
                **sample_job(f"pagination-{index}"),
                "queue_name": "pagination",
            },
        )
        assert response.status_code == 201
        job_ids.append(UUID(response.json()["id"]))

    db = TestingSessionLocal()
    try:
        base_time = datetime(2026, 1, 1, tzinfo=UTC)

        for index, job_id in enumerate(job_ids):
            job = db.get(Job, job_id)
            job.created_at = base_time + timedelta(days=index)

        db.commit()
    finally:
        db.close()

    response = client.get(
        "/api/v1/jobs",
        params={
            "queue_name": "pagination",
            "limit": 2,
            "offset": 1,
        },
    )

    assert response.status_code == 200
    data = response.json()

    assert data["total"] == 4
    assert data["limit"] == 2
    assert data["offset"] == 1
    assert len(data["items"]) == 2

    assert data["items"][0]["id"] == str(job_ids[2])
    assert data["items"][1]["id"] == str(job_ids[1])


def test_list_jobs_uses_stable_order_for_identical_timestamps():
    from datetime import datetime

    from app.models import Job

    job_ids = []

    for index in range(3):
        response = client.post(
            "/api/v1/jobs",
            json=sample_job(f"stable-order-{index}"),
        )
        assert response.status_code == 201
        job_ids.append(UUID(response.json()["id"]))

    db = TestingSessionLocal()
    try:
        same_time = datetime(2026, 1, 1, tzinfo=UTC)

        for job_id in job_ids:
            db.get(Job, job_id).created_at = same_time

        db.commit()
    finally:
        db.close()

    response = client.get("/api/v1/jobs")

    assert response.status_code == 200

    returned_ids = [
        item["id"] for item in response.json()["items"]
    ]

    expected_ids = sorted(
        [str(job_id) for job_id in job_ids],
        reverse=True,
    )

    assert returned_ids == expected_ids


def test_list_jobs_date_filters_include_boundary_values():
    from datetime import datetime, timedelta

    from app.models import Job

    job_ids = []

    for index in range(3):
        response = client.post(
            "/api/v1/jobs",
            json=sample_job(f"date-filter-{index}"),
        )
        assert response.status_code == 201
        job_ids.append(UUID(response.json()["id"]))

    db = TestingSessionLocal()
    try:
        start = datetime(2026, 2, 1, tzinfo=UTC)

        for index, job_id in enumerate(job_ids):
            db.get(Job, job_id).created_at = (
                start + timedelta(days=index)
            )

        db.commit()
    finally:
        db.close()

    response = client.get(
        "/api/v1/jobs",
        params={
            "created_after": "2026-02-01T00:00:00+00:00",
            "created_before": "2026-02-02T00:00:00+00:00",
        },
    )

    assert response.status_code == 200
    data = response.json()

    assert data["total"] == 2
    assert {
        item["id"] for item in data["items"]
    } == {
        str(job_ids[0]),
        str(job_ids[1]),
    }


def test_list_jobs_normalizes_naive_and_aware_date_filters():
    from datetime import datetime

    from app.models import Job

    response = client.post(
        "/api/v1/jobs",
        json=sample_job("timezone-filter"),
    )
    job_id = UUID(response.json()["id"])

    db = TestingSessionLocal()
    try:
        db.get(Job, job_id).created_at = datetime(
            2026, 3, 1, tzinfo=UTC
        )
        db.commit()
    finally:
        db.close()

    naive_response = client.get(
        "/api/v1/jobs",
        params={"created_after": "2026-03-01T00:00:00"},
    )

    aware_response = client.get(
        "/api/v1/jobs",
        params={
            "created_after": "2026-03-01T00:00:00+00:00"
        },
    )

    assert naive_response.status_code == 200
    assert aware_response.status_code == 200

    assert naive_response.json()["total"] == 1
    assert aware_response.json()["total"] == 1

    assert (
        naive_response.json()["items"][0]["id"]
        == aware_response.json()["items"][0]["id"]
    )


@pytest.mark.parametrize(
    "params",
    [
        {"status": "unknown_status"},
        {"priority": 11},
        {"priority": 0},
        {"limit": 101},
        {"limit": 0},
        {"offset": -1},
        {
            "created_after": "2026-03-02T00:00:00+00:00",
            "created_before": "2026-03-01T00:00:00+00:00",
        },
    ],
)
def test_list_jobs_rejects_invalid_query_parameters(params):
    response = client.get(
        "/api/v1/jobs",
        params=params,
    )

    assert response.status_code == 422
