
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db.session import Base
from app.models import Job, JobAttempt
from app.models.queue import Queue
from app.services.worker_service import (
    JobOwnershipError,
    claim_next_job,
    complete_job,
    fail_job,
    recover_expired_jobs,
    renew_job_lease,
)


@pytest.fixture
def db():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    Base.metadata.create_all(bind=engine)

    TestingSessionLocal = sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
    )

    session = TestingSessionLocal()

    try:
        yield session
    finally:
        session.close()
        Base.metadata.drop_all(bind=engine)
        engine.dispose()


def create_test_job(
    db,
    task_name="demo.echo",
    priority=5,
    max_attempts=3,
):
    # Worker claims require a persistent queue record.
    queue = db.get(Queue, "default")

    if queue is None:
        db.add(Queue(queue_name="default"))
        db.flush()

    job = Job(
        task_name=task_name,
        queue_name="default",
        payload={"message": "Hello"},
        priority=priority,
        run_at=datetime.now(UTC) - timedelta(seconds=1),
        max_attempts=max_attempts,
        attempts=0,
        status="pending",
    )

    db.add(job)
    db.commit()
    db.refresh(job)

    return job


def expire_job_lease(db, job):
    job.lease_expires_at = datetime.now(UTC) - timedelta(seconds=10)
    db.commit()
    db.refresh(job)


def test_worker_claims_pending_job(db):
    job = create_test_job(db)

    claimed_job = claim_next_job(db, "worker-01")

    assert claimed_job is not None
    assert claimed_job.id == job.id
    assert claimed_job.status == "running"
    assert claimed_job.locked_by == "worker-01"
    assert claimed_job.attempts == 1
    assert claimed_job.lease_expires_at is not None


def test_claim_creates_execution_attempt(db):
    job = create_test_job(db)

    claim_next_job(db, "worker-01")

    attempt = db.scalar(select(JobAttempt).where(JobAttempt.job_id == job.id))

    assert attempt is not None
    assert attempt.worker_id == "worker-01"
    assert attempt.attempt_number == 1
    assert attempt.status == "running"


def test_worker_returns_none_when_no_jobs_exist(db):
    claimed_job = claim_next_job(db, "worker-01")

    assert claimed_job is None


def test_worker_claims_highest_priority_job_first(db):
    create_test_job(db, "demo.echo", priority=2)
    high_priority = create_test_job(
        db,
        "demo.add",
        priority=9,
    )

    claimed_job = claim_next_job(db, "worker-01")

    assert claimed_job is not None
    assert claimed_job.id == high_priority.id


def test_successful_job_completion(db):
    job = create_test_job(db)

    claimed_job = claim_next_job(db, "worker-01")

    completed_job = complete_job(
        db,
        claimed_job.id,
        "worker-01",
        {"result": "success"},
    )

    attempt = db.scalar(select(JobAttempt).where(JobAttempt.job_id == job.id))

    assert completed_job.status == "completed"
    assert completed_job.locked_by is None
    assert completed_job.lease_expires_at is None
    assert completed_job.completed_at is not None

    assert attempt is not None
    assert attempt.status == "completed"
    assert attempt.result == {"result": "success"}
    assert attempt.duration_ms is not None
    assert attempt.duration_ms >= 0


def test_failed_job_is_scheduled_for_retry(db):
    job = create_test_job(db, max_attempts=3)

    claimed_job = claim_next_job(db, "worker-01")

    failed_job = fail_job(
        db,
        claimed_job.id,
        "worker-01",
        "Temporary service error",
        base_delay_seconds=5,
    )

    attempt = db.scalar(select(JobAttempt).where(JobAttempt.job_id == job.id))

    assert failed_job.status == "retrying"
    assert failed_job.attempts == 1

    retry_at = failed_job.run_at
    if retry_at.tzinfo is None:
        retry_at = retry_at.replace(tzinfo=UTC)

    assert retry_at > datetime.now(UTC)
    assert failed_job.locked_by is None
    assert failed_job.lease_expires_at is None

    assert attempt is not None
    assert attempt.status == "failed"
    assert attempt.error_message == "Temporary service error"
    assert attempt.duration_ms is not None


def test_exhausted_job_moves_to_dead_letter(db):
    create_test_job(db, max_attempts=1)

    claimed_job = claim_next_job(db, "worker-01")

    failed_job = fail_job(
        db,
        claimed_job.id,
        "worker-01",
        "Permanent failure",
    )

    assert failed_job.status == "dead_letter"
    assert failed_job.attempts == 1
    assert failed_job.locked_by is None
    assert failed_job.lease_expires_at is None


def test_wrong_worker_cannot_complete_job(db):
    job = create_test_job(db)

    claimed_job = claim_next_job(db, "worker-01")

    with pytest.raises(JobOwnershipError):
        complete_job(
            db,
            claimed_job.id,
            "worker-02",
            {"result": "unauthorized"},
        )

    db.refresh(job)

    assert job.status == "running"
    assert job.locked_by == "worker-01"


def test_expired_lease_is_recovered(db):
    job = create_test_job(db, max_attempts=3)

    claimed_job = claim_next_job(db, "worker-01")
    expire_job_lease(db, claimed_job)

    recovered_count = recover_expired_jobs(db)

    db.refresh(job)

    attempt = db.scalar(select(JobAttempt).where(JobAttempt.job_id == job.id))

    assert recovered_count == 1
    assert job.status == "retrying"
    assert job.locked_by is None
    assert job.lease_expires_at is None

    assert attempt is not None
    assert attempt.status == "failed"
    assert "lease expired" in attempt.error_message.lower()


def test_expired_lease_moves_exhausted_job_to_dead_letter(db):
    job = create_test_job(db, max_attempts=1)

    claimed_job = claim_next_job(db, "worker-01")
    expire_job_lease(db, claimed_job)

    recovered_count = recover_expired_jobs(db)

    db.refresh(job)

    assert recovered_count == 1
    assert job.status == "dead_letter"
    assert job.locked_by is None
    assert job.lease_expires_at is None


def test_worker_cannot_complete_job_after_lease_expiry(db):
    job = create_test_job(db)

    claimed_job = claim_next_job(db, "worker-01")
    expire_job_lease(db, claimed_job)

    with pytest.raises(JobOwnershipError):
        complete_job(
            db,
            claimed_job.id,
            "worker-01",
            {"result": "too late"},
        )

    db.refresh(job)

    assert job.status == "running"
    assert job.locked_by == "worker-01"


def test_worker_can_renew_job_lease(db):
    create_test_job(db)

    claimed_job = claim_next_job(db, "worker-01")
    original_expiry = claimed_job.lease_expires_at

    renewed_job = renew_job_lease(
        db,
        claimed_job.id,
        "worker-01",
        lease_seconds=120,
    )

    assert renewed_job.status == "running"
    assert renewed_job.locked_by == "worker-01"
    assert renewed_job.lease_expires_at > original_expiry


def test_wrong_worker_cannot_renew_job_lease(db):
    job = create_test_job(db)
    claimed_job = claim_next_job(db, "worker-01")

    with pytest.raises(JobOwnershipError):
        renew_job_lease(
            db,
            claimed_job.id,
            "worker-02",
            lease_seconds=120,
        )

    db.refresh(job)
    assert job.locked_by == "worker-01"


def test_worker_cannot_renew_expired_lease(db):
    job = create_test_job(db)
    claimed_job = claim_next_job(db, "worker-01")

    expire_job_lease(db, claimed_job)

    with pytest.raises(JobOwnershipError):
        renew_job_lease(
            db,
            claimed_job.id,
            "worker-01",
            lease_seconds=120,
        )

    db.refresh(job)
    assert job.status == "running"


@pytest.mark.parametrize(
    ("worker_id", "lease_seconds", "message"),
    [
        (" ", 60, "worker_id cannot be blank"),
        ("worker-01", 0, "lease_seconds must be positive"),
        ("worker-01", -1, "lease_seconds must be positive"),
    ],
)
def test_claim_next_job_rejects_invalid_arguments(
    db,
    worker_id,
    lease_seconds,
    message,
):
    with pytest.raises(ValueError, match=message):
        claim_next_job(
            db,
            worker_id,
            lease_seconds=lease_seconds,
        )


@pytest.mark.parametrize(
    ("limit", "base_delay", "max_delay", "message"),
    [
        (0, 5, 300, "limit must be positive"),
        (-1, 5, 300, "limit must be positive"),
        (100, 0, 300, "Retry delays must be positive"),
        (100, 5, 0, "Retry delays must be positive"),
    ],
)
def test_recover_expired_jobs_rejects_invalid_arguments(
    db,
    limit,
    base_delay,
    max_delay,
    message,
):
    with pytest.raises(ValueError, match=message):
        recover_expired_jobs(
            db,
            limit=limit,
            base_delay_seconds=base_delay,
            max_delay_seconds=max_delay,
        )


def test_worker_cannot_fail_job_owned_by_another_worker(db):
    job = create_test_job(db)
    claimed_job = claim_next_job(db, "worker-01")

    with pytest.raises(JobOwnershipError):
        fail_job(
            db,
            claimed_job.id,
            "worker-02",
            "Unauthorized failure",
        )

    db.refresh(job)

    assert job.status == "running"
    assert job.locked_by == "worker-01"


def test_worker_cannot_fail_job_after_lease_expiry(db):
    job = create_test_job(db)
    claimed_job = claim_next_job(db, "worker-01")

    expire_job_lease(db, claimed_job)

    with pytest.raises(JobOwnershipError):
        fail_job(
            db,
            claimed_job.id,
            "worker-01",
            "Late failure",
        )

    db.refresh(job)

    assert job.status == "running"
    assert job.locked_by == "worker-01"


def test_old_worker_cannot_modify_job_after_reclaim(db):
    job = create_test_job(db, max_attempts=3)

    first_claim = claim_next_job(db, "worker-01")
    expire_job_lease(db, first_claim)

    assert recover_expired_jobs(db) == 1

    db.refresh(job)

    # Make the recovered job immediately eligible for another claim.
    job.run_at = datetime.now(UTC) - timedelta(seconds=1)
    db.commit()

    second_claim = claim_next_job(db, "worker-02")

    assert second_claim is not None
    assert second_claim.id == job.id
    assert second_claim.status == "running"
    assert second_claim.locked_by == "worker-02"
    assert second_claim.attempts == 2

    with pytest.raises(JobOwnershipError):
        complete_job(
            db,
            job.id,
            "worker-01",
            {"result": "stale worker"},
        )

    with pytest.raises(JobOwnershipError):
        fail_job(
            db,
            job.id,
            "worker-01",
            "Stale worker failure",
        )

    with pytest.raises(JobOwnershipError):
        renew_job_lease(
            db,
            job.id,
            "worker-01",
            lease_seconds=120,
        )

    db.refresh(job)

    attempts = list(
        db.scalars(
            select(JobAttempt)
            .where(JobAttempt.job_id == job.id)
            .order_by(JobAttempt.attempt_number)
        ).all()
    )

    assert job.status == "running"
    assert job.locked_by == "worker-02"
    assert job.attempts == 2
    assert len(attempts) == 2
    assert attempts[0].status == "failed"
    assert attempts[1].status == "running"
    assert attempts[1].worker_id == "worker-02"


def test_recovery_rolls_back_when_execution_attempt_is_missing(db):
    job = create_test_job(db)
    claimed_job = claim_next_job(db, "worker-01")

    db.query(JobAttempt).filter(
        JobAttempt.job_id == job.id,
        JobAttempt.attempt_number == claimed_job.attempts,
    ).delete(synchronize_session=False)

    expire_job_lease(db, claimed_job)

    with pytest.raises(
        RuntimeError,
        match="Execution attempt missing",
    ):
        recover_expired_jobs(db)

    db.refresh(job)

    assert job.status == "running"
    assert job.locked_by == "worker-01"
    assert job.attempts == 1


def test_expired_job_recovery_respects_batch_limit(db):
    first_job = create_test_job(db, task_name="demo.first")
    second_job = create_test_job(db, task_name="demo.second")

    first_claim = claim_next_job(db, "worker-01")
    second_claim = claim_next_job(db, "worker-02")

    assert first_claim is not None
    assert second_claim is not None

    # Make both leases expired, with the first one expiring earlier.
    first_claim.lease_expires_at = datetime.now(UTC) - timedelta(seconds=20)
    second_claim.lease_expires_at = datetime.now(UTC) - timedelta(seconds=10)
    db.commit()

    recovered_count = recover_expired_jobs(db, limit=1)

    db.refresh(first_job)
    db.refresh(second_job)

    assert recovered_count == 1
    assert first_job.status == "retrying"
    assert second_job.status == "running"
    assert second_job.locked_by == "worker-02"

    # The next recovery cycle should recover the remaining expired job.
    second_recovered_count = recover_expired_jobs(db, limit=1)

    db.refresh(second_job)

    assert second_recovered_count == 1
    assert second_job.status == "retrying"
    assert second_job.locked_by is None


@pytest.mark.parametrize(
    ("attempt_number", "expected_delay"),
    [
        (1, 5),
        (2, 10),
        (3, 20),
        (4, 30),
        (5, 30),
    ],
)
def test_failed_job_uses_exponential_backoff_with_maximum(
    db,
    attempt_number,
    expected_delay,
):
    create_test_job(db, max_attempts=10)

    for current_attempt in range(1, attempt_number + 1):
        claimed_job = claim_next_job(db, f"worker-{current_attempt}")

        assert claimed_job is not None

        failed_job = fail_job(
            db,
            claimed_job.id,
            f"worker-{current_attempt}",
            "Temporary failure",
            base_delay_seconds=5,
            max_delay_seconds=30,
        )

        if current_attempt < attempt_number:
            # Make the retry immediately eligible for the next attempt.
            failed_job.run_at = datetime.now(UTC) - timedelta(seconds=1)
            db.commit()

    retry_at = failed_job.run_at
    if retry_at.tzinfo is None:
        retry_at = retry_at.replace(tzinfo=UTC)

    remaining_seconds = (retry_at - datetime.now(UTC)).total_seconds()

    assert failed_job.status == "retrying"
    assert expected_delay - 1 <= remaining_seconds <= expected_delay


def test_expired_job_recovery_uses_exponential_backoff(db):
    job = create_test_job(db, max_attempts=4)

    first_claim = claim_next_job(db, "worker-01")
    expire_job_lease(db, first_claim)

    assert recover_expired_jobs(
        db,
        base_delay_seconds=5,
        max_delay_seconds=30,
    ) == 1

    db.refresh(job)

    retry_at = job.run_at
    if retry_at.tzinfo is None:
        retry_at = retry_at.replace(tzinfo=UTC)

    remaining_seconds = (retry_at - datetime.now(UTC)).total_seconds()

    assert job.status == "retrying"
    assert 4 <= remaining_seconds <= 5


def test_non_retryable_failure_goes_directly_to_dead_letter(db):
    job = create_test_job(db, max_attempts=5)
    claimed_job = claim_next_job(db, "worker-01")

    failed_job = fail_job(
        db,
        claimed_job.id,
        "worker-01",
        "Permanent task error",
        retryable=False,
    )

    db.refresh(job)

    assert failed_job.status == "dead_letter"
    assert failed_job.attempts == 1
    assert job.status == "dead_letter"
    assert job.run_at == failed_job.run_at
    assert job.locked_by is None
    assert job.lease_expires_at is None


def test_complete_job_rolls_back_on_commit_failure(db, monkeypatch):
    job = create_test_job(db)
    claimed_job = claim_next_job(db, "worker-01")

    attempt = db.scalar(
        select(JobAttempt).where(JobAttempt.job_id == job.id)
    )

    original_lease = claimed_job.lease_expires_at
    original_version = claimed_job.version

    rollback_calls = []
    original_rollback = db.rollback

    def fail_commit():
        raise RuntimeError("Simulated commit failure")

    def track_rollback():
        rollback_calls.append(True)
        original_rollback()

    monkeypatch.setattr(db, "commit", fail_commit)
    monkeypatch.setattr(db, "rollback", track_rollback)

    with pytest.raises(RuntimeError, match="Simulated commit failure"):
        complete_job(
            db,
            claimed_job.id,
            "worker-01",
            {"result": "success"},
        )

    db.refresh(job)
    db.refresh(attempt)

    assert rollback_calls == [True]
    assert job.status == "running"
    assert job.locked_by == "worker-01"
    assert job.lease_expires_at == original_lease
    assert job.completed_at is None
    assert job.version == original_version

    assert attempt.status == "running"
    assert attempt.result is None
    assert attempt.finished_at is None
    assert attempt.duration_ms is None


def test_fail_job_rolls_back_on_commit_failure(db, monkeypatch):
    job = create_test_job(db)
    claimed_job = claim_next_job(db, "worker-01")

    attempt = db.scalar(
        select(JobAttempt).where(JobAttempt.job_id == job.id)
    )

    original_lease = claimed_job.lease_expires_at
    original_run_at = claimed_job.run_at
    original_version = claimed_job.version

    rollback_calls = []
    original_rollback = db.rollback

    def fail_commit():
        raise RuntimeError("Simulated commit failure")

    def track_rollback():
        rollback_calls.append(True)
        original_rollback()

    monkeypatch.setattr(db, "commit", fail_commit)
    monkeypatch.setattr(db, "rollback", track_rollback)

    with pytest.raises(RuntimeError, match="Simulated commit failure"):
        fail_job(
            db,
            claimed_job.id,
            "worker-01",
            "Simulated task failure",
        )

    db.refresh(job)
    db.refresh(attempt)

    assert rollback_calls == [True]
    assert job.status == "running"
    assert job.locked_by == "worker-01"
    assert job.lease_expires_at == original_lease
    assert job.run_at == original_run_at
    assert job.last_error is None
    assert job.version == original_version

    assert attempt.status == "running"
    assert attempt.error_message is None
    assert attempt.finished_at is None
    assert attempt.duration_ms is None


def test_renew_job_lease_rolls_back_on_commit_failure(
    db,
    monkeypatch,
):
    job = create_test_job(db)
    claimed_job = claim_next_job(db, "worker-01")

    original_lease = claimed_job.lease_expires_at
    original_updated_at = claimed_job.updated_at
    original_version = claimed_job.version

    rollback_calls = []
    original_rollback = db.rollback

    def fail_commit():
        raise RuntimeError("Simulated commit failure")

    def track_rollback():
        rollback_calls.append(True)
        original_rollback()

    monkeypatch.setattr(db, "commit", fail_commit)
    monkeypatch.setattr(db, "rollback", track_rollback)

    with pytest.raises(RuntimeError, match="Simulated commit failure"):
        renew_job_lease(
            db,
            claimed_job.id,
            "worker-01",
            lease_seconds=120,
        )

    db.refresh(job)

    assert rollback_calls == [True]
    assert job.status == "running"
    assert job.locked_by == "worker-01"
    assert job.lease_expires_at == original_lease
    assert job.updated_at == original_updated_at
    assert job.version == original_version
