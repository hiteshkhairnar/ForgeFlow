
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db.session import Base
from app.models.worker import Worker
from app.services import worker_registry_service as registry


@pytest.fixture
def registry_db(monkeypatch):
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    Base.metadata.create_all(engine)

    TestingSessionLocal = sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
    )

    db = TestingSessionLocal()

    try:
        yield db
    finally:
        db.close()
        Base.metadata.drop_all(engine)
        engine.dispose()


def create_test_worker(
    db,
    worker_id="worker-test",
    status="active",
    heartbeat_at=None,
):
    now = datetime.now(UTC)

    worker = Worker(
        worker_id=worker_id,
        hostname="test-host",
        process_id=1234,
        status=status,
        current_job_id=None,
        started_at=now,
        last_heartbeat_at=heartbeat_at or now,
        stopped_at=None,
    )

    db.add(worker)
    db.commit()
    db.refresh(worker)

    return worker


def test_recent_active_worker_is_online(registry_db):
    worker = create_test_worker(registry_db)

    assert registry.is_worker_online(worker) is True


def test_worker_with_expired_heartbeat_is_offline(registry_db):
    stale_heartbeat = datetime.now(UTC) - timedelta(seconds=46)

    worker = create_test_worker(
        registry_db,
        heartbeat_at=stale_heartbeat,
    )

    assert registry.is_worker_online(worker) is False


def test_worker_at_heartbeat_timeout_boundary_is_online(
    registry_db,
    monkeypatch,
):
    now = datetime.now(UTC)

    monkeypatch.setattr(
        registry,
        "utc_now",
        lambda: now,
    )

    worker = create_test_worker(
        registry_db,
        heartbeat_at=now - timedelta(
            seconds=registry.WORKER_HEARTBEAT_TIMEOUT_SECONDS
        ),
    )

    assert registry.is_worker_online(worker) is True


def test_worker_with_future_heartbeat_is_offline(registry_db):
    future_heartbeat = datetime.now(UTC) + timedelta(seconds=5)

    worker = create_test_worker(
        registry_db,
        heartbeat_at=future_heartbeat,
    )

    assert registry.is_worker_online(worker) is False


def test_stopped_worker_is_offline_even_with_recent_heartbeat(
    registry_db,
):
    worker = create_test_worker(
        registry_db,
        status="stopped",
    )

    assert registry.is_worker_online(worker) is False


def test_naive_heartbeat_datetime_is_treated_as_utc(registry_db):
    naive_heartbeat = datetime.now(UTC).replace(tzinfo=None)

    worker = create_test_worker(
        registry_db,
        heartbeat_at=naive_heartbeat,
    )

    assert registry.is_worker_online(worker) is True


def test_as_utc_preserves_aware_utc_datetime():
    now = datetime.now(UTC)

    assert registry.as_utc(now) == now


def test_as_utc_converts_other_timezone_to_utc():
    from datetime import timezone

    offset = timezone(timedelta(hours=5, minutes=30))
    local_time = datetime(2026, 12, 4, 12, 0, tzinfo=offset)

    converted = registry.as_utc(local_time)

    assert converted.tzinfo == UTC
    assert converted.hour == 6
    assert converted.minute == 30


def test_worker_counts_include_online_and_offline_workers(registry_db):
    now = datetime.now(UTC)

    create_test_worker(
        registry_db,
        worker_id="worker-online",
        heartbeat_at=now,
    )

    create_test_worker(
        registry_db,
        worker_id="worker-stale",
        heartbeat_at=now - timedelta(seconds=60),
    )

    create_test_worker(
        registry_db,
        worker_id="worker-stopped",
        status="stopped",
        heartbeat_at=now,
    )

    assert registry.get_worker_counts(registry_db) == (3, 1, 2)


def test_worker_counts_for_empty_database(registry_db):
    assert registry.get_worker_counts(registry_db) == (0, 0, 0)


def test_register_worker_creates_new_worker(registry_db):
    worker = registry.register_worker(
        registry_db,
        worker_id="worker-new",
        hostname="production-host",
        process_id=4321,
    )

    assert worker.worker_id == "worker-new"
    assert worker.hostname == "production-host"
    assert worker.process_id == 4321
    assert worker.status == "active"
    assert worker.current_job_id is None
    assert worker.stopped_at is None
    assert worker.started_at is not None
    assert worker.last_heartbeat_at is not None


def test_register_worker_refreshes_existing_worker(registry_db):
    worker = create_test_worker(
        registry_db,
        worker_id="worker-existing",
        status="stopped",
    )

    worker.current_job_id = "old-job-id"
    worker.stopped_at = datetime.now(UTC)
    registry_db.commit()

    refreshed = registry.register_worker(
        registry_db,
        worker_id="worker-existing",
        hostname="updated-host",
        process_id=5678,
    )

    assert refreshed.worker_id == "worker-existing"
    assert refreshed.hostname == "updated-host"
    assert refreshed.process_id == 5678
    assert refreshed.status == "active"
    assert refreshed.current_job_id is None
    assert refreshed.stopped_at is None


@pytest.mark.parametrize(
    ("worker_id", "hostname", "process_id", "message"),
    [
        (" ", "test-host", 1234, "worker_id cannot be blank"),
        ("worker-test", " ", 1234, "hostname cannot be blank"),
        ("worker-test", "test-host", 0, "process_id must be positive"),
        ("worker-test", "test-host", -1, "process_id must be positive"),
    ],
)
def test_register_worker_rejects_invalid_arguments(
    registry_db,
    worker_id,
    hostname,
    process_id,
    message,
):
    with pytest.raises(ValueError, match=message):
        registry.register_worker(
            registry_db,
            worker_id=worker_id,
            hostname=hostname,
            process_id=process_id,
        )


def test_record_worker_heartbeat_updates_worker(registry_db):
    worker = create_test_worker(
        registry_db,
        status="stopped",
    )

    worker.current_job_id = None
    worker.stopped_at = datetime.now(UTC)
    registry_db.commit()

    updated = registry.record_worker_heartbeat(
        registry_db,
        worker_id=worker.worker_id,
        current_job_id="job-123",
    )

    assert updated.status == "active"
    assert updated.current_job_id == "job-123"
    assert updated.stopped_at is None
    assert updated.last_heartbeat_at is not None


def test_record_worker_heartbeat_without_current_job(registry_db):
    worker = create_test_worker(registry_db)

    updated = registry.record_worker_heartbeat(
        registry_db,
        worker_id=worker.worker_id,
    )

    assert updated.status == "active"
    assert updated.current_job_id is None


def test_record_worker_heartbeat_rejects_unregistered_worker(
    registry_db,
):
    with pytest.raises(
        ValueError,
        match="Worker missing-worker is not registered",
    ):
        registry.record_worker_heartbeat(
            registry_db,
            worker_id="missing-worker",
        )


def test_stop_worker_marks_worker_as_stopped(registry_db):
    worker = create_test_worker(registry_db)

    registry.stop_worker(
        registry_db,
        worker_id=worker.worker_id,
    )

    registry_db.refresh(worker)

    assert worker.status == "stopped"
    assert worker.current_job_id is None
    assert worker.stopped_at is not None
    assert worker.last_heartbeat_at is not None


def test_stop_worker_handles_missing_worker(registry_db):
    registry.stop_worker(
        registry_db,
        worker_id="missing-worker",
    )


def test_list_workers_orders_by_heartbeat_then_worker_id(registry_db):
    now = datetime.now(UTC)

    create_test_worker(
        registry_db,
        worker_id="worker-b",
        heartbeat_at=now - timedelta(seconds=10),
    )
    create_test_worker(
        registry_db,
        worker_id="worker-c",
        heartbeat_at=now,
    )
    create_test_worker(
        registry_db,
        worker_id="worker-a",
        heartbeat_at=now,
    )

    workers = registry.list_workers(registry_db)

    assert [worker.worker_id for worker in workers] == [
        "worker-a",
        "worker-c",
        "worker-b",
    ]


def test_get_worker_returns_existing_worker(registry_db):
    worker = create_test_worker(
        registry_db,
        worker_id="worker-lookup",
    )

    result = registry.get_worker(
        registry_db,
        worker_id="worker-lookup",
    )

    assert result is not None
    assert result.worker_id == worker.worker_id


def test_get_worker_returns_none_for_missing_worker(registry_db):
    result = registry.get_worker(
        registry_db,
        worker_id="missing-worker",
    )

    assert result is None


def test_get_worker_response_data_returns_expected_fields(
    registry_db,
):
    worker = create_test_worker(
        registry_db,
        worker_id="worker-response",
    )

    response = registry.get_worker_response_data(worker)

    assert response == {
        "worker_id": "worker-response",
        "hostname": "test-host",
        "process_id": 1234,
        "status": "active",
        "is_online": True,
        "current_job_id": None,
        "started_at": worker.started_at,
        "last_heartbeat_at": worker.last_heartbeat_at,
        "stopped_at": None,
    }


def test_get_worker_response_data_marks_stale_worker_offline(
    registry_db,
):
    worker = create_test_worker(
        registry_db,
        heartbeat_at=datetime.now(UTC) - timedelta(seconds=60),
    )

    response = registry.get_worker_response_data(worker)

    assert response["status"] == "active"
    assert response["is_online"] is False


def test_get_workers_returns_registered_workers(registry_db):
    create_test_worker(
        registry_db,
        worker_id="worker-one",
    )
    create_test_worker(
        registry_db,
        worker_id="worker-two",
    )

    workers = registry.get_workers(registry_db)
    expected_workers = registry.list_workers(registry_db)

    assert [worker.worker_id for worker in workers] == [
        worker.worker_id for worker in expected_workers
    ]
    assert {worker.worker_id for worker in workers} == {
        "worker-one",
        "worker-two",
    }


def test_register_worker_rolls_back_when_commit_fails(
    registry_db,
    monkeypatch,
):
    registry_db.connection().exec_driver_sql("BEGIN")
    rollback_calls = []
    original_rollback = registry_db.rollback

    def fail_commit():
        raise RuntimeError("Simulated commit failure")

    def track_rollback():
        rollback_calls.append(True)
        original_rollback()

    monkeypatch.setattr(registry_db, "commit", fail_commit)
    monkeypatch.setattr(registry_db, "rollback", track_rollback)

    with pytest.raises(RuntimeError, match="Simulated commit failure"):
        registry.register_worker(
            registry_db,
            worker_id="worker-failed",
            hostname="test-host",
            process_id=1234,
        )

    assert rollback_calls == [True]
    assert registry_db.get(Worker, "worker-failed") is None


def test_register_worker_existing_worker_rolls_back_on_failure(
    registry_db,
    monkeypatch,
):
    worker = create_test_worker(
        registry_db,
        worker_id="worker-existing",
        status="stopped",
    )

    original_hostname = worker.hostname
    original_process_id = worker.process_id
    original_started_at = worker.started_at

    rollback_calls = []
    original_rollback = registry_db.rollback

    def fail_commit():
        raise RuntimeError("Simulated commit failure")

    def track_rollback():
        rollback_calls.append(True)
        original_rollback()

    monkeypatch.setattr(registry_db, "commit", fail_commit)
    monkeypatch.setattr(registry_db, "rollback", track_rollback)

    with pytest.raises(RuntimeError, match="Simulated commit failure"):
        registry.register_worker(
            registry_db,
            worker_id="worker-existing",
            hostname="updated-host",
            process_id=5678,
        )

    registry_db.refresh(worker)

    assert rollback_calls == [True]
    assert worker.hostname == original_hostname
    assert worker.process_id == original_process_id
    assert worker.status == "stopped"
    assert worker.started_at == original_started_at


def test_record_worker_heartbeat_rolls_back_on_commit_failure(
    registry_db,
    monkeypatch,
):
    worker = create_test_worker(
        registry_db,
        status="stopped",
    )

    original_heartbeat = worker.last_heartbeat_at
    original_stopped_at = datetime.now(UTC)
    worker.stopped_at = original_stopped_at
    registry_db.commit()

    rollback_calls = []
    original_rollback = registry_db.rollback

    def fail_commit():
        raise RuntimeError("Simulated commit failure")

    def track_rollback():
        rollback_calls.append(True)
        original_rollback()

    monkeypatch.setattr(registry_db, "commit", fail_commit)
    monkeypatch.setattr(registry_db, "rollback", track_rollback)

    with pytest.raises(RuntimeError, match="Simulated commit failure"):
        registry.record_worker_heartbeat(
            registry_db,
            worker_id=worker.worker_id,
            current_job_id="job-new",
        )

    registry_db.refresh(worker)

    assert rollback_calls == [True]
    assert worker.status == "stopped"
    assert worker.current_job_id is None
    assert registry.as_utc(worker.stopped_at) == original_stopped_at
    assert worker.last_heartbeat_at == original_heartbeat


def test_stop_worker_rolls_back_on_commit_failure(
    registry_db,
    monkeypatch,
):
    worker = create_test_worker(
        registry_db,
        status="active",
    )

    original_heartbeat = worker.last_heartbeat_at

    rollback_calls = []
    original_rollback = registry_db.rollback

    def fail_commit():
        raise RuntimeError("Simulated commit failure")

    def track_rollback():
        rollback_calls.append(True)
        original_rollback()

    monkeypatch.setattr(registry_db, "commit", fail_commit)
    monkeypatch.setattr(registry_db, "rollback", track_rollback)

    with pytest.raises(RuntimeError, match="Simulated commit failure"):
        registry.stop_worker(
            registry_db,
            worker_id=worker.worker_id,
        )

    registry_db.refresh(worker)

    assert rollback_calls == [True]
    assert worker.status == "active"
    assert worker.current_job_id is None
    assert worker.stopped_at is None
    assert worker.last_heartbeat_at == original_heartbeat
