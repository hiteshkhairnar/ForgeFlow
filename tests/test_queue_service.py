
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import create_engine
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db.session import Base
from app.models.job import Job
from app.models.queue import Queue
from app.services.queue_service import (
    ensure_queue,
    get_queue_summary,
    list_queue_summaries,
    set_queue_paused,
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
    queue_name="default",
    status="pending",
    run_at=None,
):
    if db.get(Queue, queue_name) is None:
        db.add(Queue(queue_name=queue_name))
        db.flush()

    job = Job(
        task_name="demo.echo",
        queue_name=queue_name,
        payload={"message": "Queue test"},
        priority=5,
        run_at=run_at or datetime.now(UTC) - timedelta(seconds=5),
        max_attempts=3,
        attempts=0,
        status=status,
    )

    db.add(job)
    db.commit()
    db.refresh(job)

    return job


def test_ensure_queue_creates_new_queue(db):
    queue = ensure_queue(db, "emails")

    assert queue.queue_name == "emails"
    assert queue.is_paused is False
    assert db.get(Queue, "emails") is not None


def test_ensure_queue_returns_existing_queue(db):
    original = Queue(queue_name="emails", is_paused=True)
    db.add(original)
    db.commit()

    queue = ensure_queue(db, "emails")

    assert queue.queue_name == original.queue_name
    assert queue.is_paused is True


def test_ensure_queue_does_not_create_duplicate(db):
    first = ensure_queue(db, "emails")
    db.commit()

    second = ensure_queue(db, "emails")

    assert first.queue_name == second.queue_name
    assert db.query(Queue).filter_by(queue_name="emails").count() == 1


def test_queue_rejects_blank_name(db):
    db.add(Queue(queue_name="   "))

    with pytest.raises(IntegrityError):
        db.commit()

    db.rollback()

    assert db.get(Queue, "   ") is None


def test_list_queue_summaries_includes_empty_persisted_queues(db):
    db.add(Queue(queue_name="empty-queue"))
    db.commit()

    summaries = list_queue_summaries(db)

    assert len(summaries) == 1
    assert summaries[0]["queue_name"] == "empty-queue"
    assert summaries[0]["total_jobs"] == 0
    assert summaries[0]["queue_depth"] == 0
    assert summaries[0]["is_paused"] is False


def test_list_queue_summaries_includes_legacy_job_queue_names(db):
    job = Job(
        task_name="demo.echo",
        queue_name="legacy-queue",
        payload={"message": "Legacy"},
        priority=5,
        run_at=datetime.now(UTC) - timedelta(seconds=5),
        max_attempts=3,
        attempts=0,
        status="pending",
    )

    db.add(job)
    db.commit()

    summaries = list_queue_summaries(db)

    assert len(summaries) == 1
    assert summaries[0]["queue_name"] == "legacy-queue"
    assert summaries[0]["total_jobs"] == 1


def test_list_queue_summaries_counts_job_statuses(db):
    create_test_job(db, status="pending")
    create_test_job(db, status="running")
    create_test_job(db, status="retrying")
    create_test_job(db, status="completed")
    create_test_job(db, status="dead_letter")
    create_test_job(db, status="cancelled")

    summary = get_queue_summary(db, "default")

    assert summary is not None
    assert summary["total_jobs"] == 6
    assert summary["pending_jobs"] == 1
    assert summary["running_jobs"] == 1
    assert summary["retrying_jobs"] == 1
    assert summary["completed_jobs"] == 1
    assert summary["dead_letter_jobs"] == 1
    assert summary["cancelled_jobs"] == 1


def test_queue_depth_counts_only_due_pending_and_retrying_jobs(db):
    now = datetime.now(UTC)

    create_test_job(
        db,
        status="pending",
        run_at=now - timedelta(seconds=10),
    )
    create_test_job(
        db,
        status="pending",
        run_at=now + timedelta(minutes=5),
    )
    create_test_job(
        db,
        status="retrying",
        run_at=now - timedelta(seconds=10),
    )
    create_test_job(
        db,
        status="retrying",
        run_at=now + timedelta(minutes=5),
    )
    create_test_job(db, status="running")
    create_test_job(db, status="completed")

    summary = get_queue_summary(db, "default")

    assert summary is not None
    assert summary["queue_depth"] == 2


def test_get_queue_summary_returns_none_for_missing_queue(db):
    summary = get_queue_summary(db, "missing-queue")

    assert summary is None
    assert db.get(Queue, "missing-queue") is None


def test_set_queue_paused_creates_and_pauses_queue(db):
    queue = set_queue_paused(db, "emails", True)

    assert queue.queue_name == "emails"
    assert queue.is_paused is True

    persisted = db.get(Queue, "emails")
    assert persisted is not None
    assert persisted.is_paused is True


def test_set_queue_paused_can_resume_queue(db):
    db.add(Queue(queue_name="emails", is_paused=True))
    db.commit()

    queue = set_queue_paused(db, "emails", False)

    assert queue.is_paused is False

    persisted = db.get(Queue, "emails")
    assert persisted is not None
    assert persisted.is_paused is False


def test_set_queue_paused_is_idempotent(db):
    first = set_queue_paused(db, "emails", True)
    second = set_queue_paused(db, "emails", True)

    assert first.is_paused is True
    assert second.is_paused is True

    assert db.query(Queue).filter_by(queue_name="emails").count() == 1


def test_pause_state_appears_in_queue_summary(db):
    set_queue_paused(db, "emails", True)

    summary = get_queue_summary(db, "emails")

    assert summary is not None
    assert summary["is_paused"] is True


def test_resume_state_appears_in_queue_summary(db):
    set_queue_paused(db, "emails", True)
    set_queue_paused(db, "emails", False)

    summary = get_queue_summary(db, "emails")

    assert summary is not None
    assert summary["is_paused"] is False
