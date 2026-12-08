
from datetime import UTC, datetime

import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db.session import Base
from app.models import Job
from app.models.queue import Queue
from app.schemas.job import JobCreate
from app.services.job_service import (
    DuplicateIdempotencyKeyError,
    create_job,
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


def make_job_data(
    idempotency_key="job-service-test",
):
    return JobCreate(
        task_name="demo.echo",
        queue_name="job-service-queue",
        payload={"message": "Job service test"},
        priority=5,
        run_at=datetime.now(UTC),
        max_attempts=3,
        idempotency_key=idempotency_key,
    )


def test_create_job_persists_job_and_queue(db):
    job = create_job(db, make_job_data())

    persisted_job = db.get(Job, job.id)
    persisted_queue = db.get(Queue, "job-service-queue")

    assert persisted_job is not None
    assert persisted_job.task_name == "demo.echo"
    assert persisted_job.idempotency_key == "job-service-test"

    assert persisted_queue is not None
    assert persisted_queue.queue_name == "job-service-queue"


def test_create_job_rejects_duplicate_idempotency_key(db):
    create_job(db, make_job_data())

    with pytest.raises(DuplicateIdempotencyKeyError):
        create_job(db, make_job_data())

    jobs = list(db.scalars(select(Job)).all())

    assert len(jobs) == 1


def test_create_job_preserves_unrelated_integrity_error(db):
    create_job(db, make_job_data())

    invalid_job = Job(
        task_name="demo.echo",
        queue_name="job-service-queue",
        payload={"message": "Invalid priority"},
        priority=11,
        run_at=datetime.now(UTC),
        max_attempts=3,
        attempts=0,
        idempotency_key="job-service-test",
    )

    db.add(invalid_job)

    with pytest.raises(IntegrityError):
        db.commit()

    db.rollback()

    assert db.scalar(select(Job.id).where(
        Job.idempotency_key == "job-service-test"
    )) is not None

    assert len(list(db.scalars(select(Job)).all())) == 1


def test_create_job_rolls_back_when_commit_fails(db, monkeypatch):
    rollback_called = False
    db.connection().exec_driver_sql("BEGIN")

    def fail_commit():
        raise RuntimeError("Simulated commit failure")

    original_rollback = db.rollback

    def track_rollback():
        nonlocal rollback_called
        rollback_called = True
        original_rollback()

    monkeypatch.setattr(db, "commit", fail_commit)
    monkeypatch.setattr(db, "rollback", track_rollback)

    with pytest.raises(
        RuntimeError,
        match="Simulated commit failure",
    ):
        create_job(db, make_job_data())

    assert rollback_called
    assert db.scalar(select(Job.id)) is None
    assert db.get(Queue, "job-service-queue") is None


def test_session_remains_usable_after_duplicate_key_error(db):
    create_job(db, make_job_data())

    with pytest.raises(DuplicateIdempotencyKeyError):
        create_job(db, make_job_data())

    new_job = create_job(
        db,
        make_job_data("different-idempotency-key"),
    )

    assert new_job.idempotency_key == "different-idempotency-key"
    assert len(list(db.scalars(select(Job)).all())) == 2
