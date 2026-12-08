
import signal
import threading
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db.session import Base
from app.models.job import Job
from app.models.job_attempt import JobAttempt
from app.models.queue import Queue
from app.workers import runner


@pytest.fixture
def runner_db(monkeypatch):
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

    monkeypatch.setattr(
        runner,
        "SessionLocal",
        TestingSessionLocal,
    )

    db = TestingSessionLocal()

    try:
        yield db
    finally:
        db.close()
        Base.metadata.drop_all(engine)
        engine.dispose()


def create_test_job(
    db,
    task_name="demo.echo",
    payload=None,
    max_attempts=3,
):
    queue = db.scalar(
        select(Queue).where(Queue.queue_name == "default")
    )

    if queue is None:
        queue = Queue(queue_name="default")
        db.add(queue)
        db.flush()

    job = Job(
        queue_name="default",
        task_name=task_name,
        payload=payload if payload is not None else {"message": "Hello"},
        status="pending",
        priority=5,
        max_attempts=max_attempts,
        attempts=0,
        run_at=datetime.now(UTC) - timedelta(seconds=1),
    )

    db.add(job)
    db.commit()
    db.refresh(job)

    return job


def disable_heartbeat(monkeypatch):
    def fake_heartbeat_loop(
        job_id,
        worker_id,
        lease_seconds,
        stop_event,
        ownership_lost_event,
    ):
        stop_event.wait()

    monkeypatch.setattr(
        runner,
        "heartbeat_loop",
        fake_heartbeat_loop,
    )

    monkeypatch.setattr(
        runner,
        "update_worker_heartbeat",
        lambda worker_id, current_job_id=None: None,
    )


def test_process_one_job_completes_successfully(
    runner_db,
    monkeypatch,
):
    disable_heartbeat(monkeypatch)

    job = create_test_job(
        runner_db,
        task_name="demo.echo",
        payload={"message": "Hello ForgeFlow"},
    )

    processed = runner.process_one_job(
        runner_db,
        "runner-test",
    )

    runner_db.refresh(job)

    attempt = runner_db.scalar(
        select(JobAttempt).where(JobAttempt.job_id == job.id)
    )

    assert processed is True
    assert job.status == "completed"
    assert attempt is not None
    assert attempt.status == "completed"
    assert attempt.result == {"echo": {"message": "Hello ForgeFlow"}}
    assert attempt.finished_at is not None
    assert job.locked_by is None
    assert job.lease_expires_at is None


def test_process_one_job_records_task_failure(
    runner_db,
    monkeypatch,
):
    disable_heartbeat(monkeypatch)

    job = create_test_job(
        runner_db,
        task_name="demo.add",
        payload={"a": "invalid", "b": 2},
    )

    processed = runner.process_one_job(
        runner_db,
        "runner-test",
    )

    runner_db.refresh(job)

    attempt = runner_db.scalar(
        select(JobAttempt).where(JobAttempt.job_id == job.id)
    )

    assert processed is True
    assert job.status == "dead_letter"
    assert "numeric values" in job.last_error
    assert attempt is not None
    assert attempt.status == "failed"
    assert "numeric values" in attempt.error_message
    assert attempt.finished_at is not None


def test_process_one_job_records_unknown_task_failure(
    runner_db,
    monkeypatch,
):
    disable_heartbeat(monkeypatch)

    job = create_test_job(
        runner_db,
        task_name="unknown.task",
    )

    processed = runner.process_one_job(
        runner_db,
        "runner-test",
    )

    runner_db.refresh(job)

    attempt = runner_db.scalar(
        select(JobAttempt).where(JobAttempt.job_id == job.id)
    )

    assert processed is True
    assert job.status == "dead_letter"
    assert "Unknown task" in job.last_error
    assert attempt is not None
    assert attempt.status == "failed"
    assert "Unknown task" in attempt.error_message


def test_process_one_job_retries_transient_task_failure(
    runner_db,
    monkeypatch,
):
    disable_heartbeat(monkeypatch)

    def failing_task(task_name, payload):
        raise RuntimeError("Temporary service outage")

    monkeypatch.setattr(
        runner,
        "execute_task",
        failing_task,
    )

    job = create_test_job(
        runner_db,
        task_name="demo.echo",
        payload={"message": "Hello"},
    )

    processed = runner.process_one_job(
        runner_db,
        "runner-test",
    )

    runner_db.refresh(job)

    attempt = runner_db.scalar(
        select(JobAttempt).where(JobAttempt.job_id == job.id)
    )

    assert processed is True
    assert job.status == "retrying"
    assert job.last_error == "Temporary service outage"
    assert attempt is not None
    assert attempt.status == "failed"
    assert attempt.error_message == "Temporary service outage"
    assert attempt.finished_at is not None


def test_process_one_job_returns_false_when_queue_is_empty(
    runner_db,
):
    processed = runner.process_one_job(
        runner_db,
        "runner-test",
    )

    assert processed is False


def test_process_one_job_does_not_commit_after_ownership_loss(
    runner_db,
    monkeypatch,
):
    def lose_ownership(
        job_id,
        worker_id,
        lease_seconds,
        stop_event,
        ownership_lost_event,
    ):
        ownership_lost_event.set()
        stop_event.wait()

    monkeypatch.setattr(
        runner,
        "heartbeat_loop",
        lose_ownership,
    )

    monkeypatch.setattr(
        runner,
        "update_worker_heartbeat",
        lambda worker_id, current_job_id=None: None,
    )

    job = create_test_job(runner_db)

    processed = runner.process_one_job(
        runner_db,
        "runner-test",
    )

    runner_db.refresh(job)

    attempt = runner_db.scalar(
        select(JobAttempt).where(JobAttempt.job_id == job.id)
    )

    assert processed is True
    assert job.status == "running"
    assert job.locked_by == "runner-test"
    assert attempt is not None
    assert attempt.status == "running"
    assert attempt.result is None


def test_completion_persistence_error_propagates_without_false_success(
    runner_db,
    monkeypatch,
):
    disable_heartbeat(monkeypatch)

    def fail_completion(**kwargs):
        raise RuntimeError("Database completion failure")

    monkeypatch.setattr(
        runner,
        "complete_job",
        fail_completion,
    )

    job = create_test_job(runner_db)

    with pytest.raises(
        RuntimeError,
        match="Database completion failure",
    ):
        runner.process_one_job(
            runner_db,
            "runner-test",
        )

    runner_db.refresh(job)

    attempt = runner_db.scalar(
        select(JobAttempt).where(JobAttempt.job_id == job.id)
    )

    assert job.status == "running"
    assert job.locked_by == "runner-test"
    assert attempt is not None
    assert attempt.status == "running"


def test_failure_persistence_error_propagates(
    runner_db,
    monkeypatch,
):
    disable_heartbeat(monkeypatch)

    def fail_persistence(**kwargs):
        raise RuntimeError("Database failure persistence error")

    monkeypatch.setattr(
        runner,
        "fail_job",
        fail_persistence,
    )

    job = create_test_job(
        runner_db,
        task_name="demo.add",
        payload={"a": "invalid", "b": 2},
    )

    with pytest.raises(
        RuntimeError,
        match="Database failure persistence error",
    ):
        runner.process_one_job(
            runner_db,
            "runner-test",
        )

    runner_db.refresh(job)

    attempt = runner_db.scalar(
        select(JobAttempt).where(JobAttempt.job_id == job.id)
    )

    assert job.status == "running"
    assert job.locked_by == "runner-test"
    assert attempt is not None
    assert attempt.status == "running"


def test_run_worker_does_not_send_idle_heartbeat_after_processing_error(
    monkeypatch,
):
    heartbeat_calls = []

    class FakeDB:
        def close(self):
            pass

    class FakeShutdownEvent:
        def __init__(self):
            self.stopped = False

        def clear(self):
            self.stopped = False

        def is_set(self):
            return self.stopped

        def wait(self, timeout=None):
            self.stopped = True
            return True

        def set(self):
            self.stopped = True

    monkeypatch.setattr(
        runner,
        "shutdown_event",
        FakeShutdownEvent(),
    )
    monkeypatch.setattr(runner, "SessionLocal", FakeDB)
    monkeypatch.setattr(runner, "get_worker_id", lambda: "runner-test")
    monkeypatch.setattr(runner, "install_signal_handlers", lambda: None)
    monkeypatch.setattr(
        runner,
        "register_worker",
        lambda *args, **kwargs: None,
    )
    monkeypatch.setattr(
        runner,
        "stop_worker",
        lambda *args, **kwargs: None,
    )
    monkeypatch.setattr(
        runner,
        "process_one_job",
        lambda *args, **kwargs: (_ for _ in ()).throw(
            RuntimeError("Simulated persistence failure")
        ),
    )
    monkeypatch.setattr(
        runner,
        "update_worker_heartbeat",
        lambda worker_id, current_job_id=None: heartbeat_calls.append(
            current_job_id
        ),
    )

    runner.run_worker(poll_interval_seconds=0.01)

    assert heartbeat_calls == []


def test_shutdown_signal_sets_shutdown_event(monkeypatch):
    test_shutdown_event = threading.Event()

    monkeypatch.setattr(
        runner,
        "shutdown_event",
        test_shutdown_event,
    )

    runner.handle_shutdown_signal(signal.SIGINT, None)

    assert test_shutdown_event.is_set()


def test_run_worker_finishes_current_job_before_shutdown(monkeypatch):
    shutdown_event = threading.Event()
    processed_jobs = []
    stopped_workers = []

    class FakeDB:
        def close(self):
            pass

    monkeypatch.setattr(runner, "shutdown_event", shutdown_event)
    monkeypatch.setattr(runner, "SessionLocal", FakeDB)
    monkeypatch.setattr(runner, "install_signal_handlers", lambda: None)
    monkeypatch.setattr(runner, "get_worker_id", lambda: "runner-test")
    monkeypatch.setattr(
        runner,
        "register_worker",
        lambda *args, **kwargs: None,
    )
    monkeypatch.setattr(
        runner,
        "stop_worker",
        lambda *args, **kwargs: stopped_workers.append(True),
    )

    def fake_process_one_job(db, worker_id):
        processed_jobs.append(worker_id)

        # Simulate shutdown arriving during the current job.
        shutdown_event.set()

        # The current job completes before the worker exits.
        return True

    monkeypatch.setattr(
        runner,
        "process_one_job",
        fake_process_one_job,
    )

    try:
        runner.run_worker(poll_interval_seconds=0.01)

        assert processed_jobs == ["runner-test"]
        assert stopped_workers == [True]
    finally:
        shutdown_event.clear()


def test_install_signal_handlers_registers_sigint_and_sigterm(monkeypatch):
    registered_handlers = []

    def fake_signal_handler(signum, handler):
        registered_handlers.append((signum, handler))

    monkeypatch.setattr(
        runner.signal,
        "signal",
        fake_signal_handler,
    )

    runner.install_signal_handlers()

    assert len(registered_handlers) == 2
    assert registered_handlers == [
        (signal.SIGINT, runner.handle_shutdown_signal),
        (signal.SIGTERM, runner.handle_shutdown_signal),
    ]

def test_run_worker_shuts_down_while_idle_and_cleans_up(monkeypatch):
    shutdown_event = threading.Event()
    heartbeat_calls = []
    stopped_workers = []
    closed_sessions = []

    class FakeDB:
        def close(self):
            closed_sessions.append(True)

    monkeypatch.setattr(runner, "shutdown_event", shutdown_event)
    monkeypatch.setattr(runner, "SessionLocal", FakeDB)
    monkeypatch.setattr(runner, "get_worker_id", lambda: "runner-test")
    monkeypatch.setattr(runner, "install_signal_handlers", shutdown_event.set)

    monkeypatch.setattr(
        runner,
        "register_worker",
        lambda *args, **kwargs: None,
    )
    monkeypatch.setattr(
        runner,
        "process_one_job",
        lambda *args, **kwargs: False,
    )
    monkeypatch.setattr(
        runner,
        "update_worker_heartbeat",
        lambda *args, **kwargs: heartbeat_calls.append(True),
    )
    monkeypatch.setattr(
        runner,
        "stop_worker",
        lambda db, worker_id: stopped_workers.append(worker_id),
    )

    runner.run_worker(poll_interval_seconds=0.01)

    assert heartbeat_calls == []
    assert stopped_workers == ["runner-test"]
    assert len(closed_sessions) == 2


def test_run_worker_does_not_send_more_heartbeats_after_idle_shutdown(
    monkeypatch,
):
    shutdown_event = threading.Event()
    heartbeat_calls = []
    stopped_workers = []

    class FakeDB:
        def close(self):
            pass

    def record_idle_heartbeat(worker_id, current_job_id=None):
        heartbeat_calls.append((worker_id, current_job_id))
        shutdown_event.set()

    monkeypatch.setattr(runner, "shutdown_event", shutdown_event)
    monkeypatch.setattr(runner, "SessionLocal", FakeDB)
    monkeypatch.setattr(runner, "get_worker_id", lambda: "runner-test")
    monkeypatch.setattr(runner, "install_signal_handlers", lambda: None)

    monkeypatch.setattr(
        runner,
        "register_worker",
        lambda *args, **kwargs: None,
    )
    monkeypatch.setattr(
        runner,
        "process_one_job",
        lambda *args, **kwargs: False,
    )
    monkeypatch.setattr(
        runner,
        "update_worker_heartbeat",
        record_idle_heartbeat,
    )
    monkeypatch.setattr(
        runner,
        "stop_worker",
        lambda db, worker_id: stopped_workers.append(worker_id),
    )

    runner.run_worker(poll_interval_seconds=0.01)

    assert heartbeat_calls == [("runner-test", None)]
    assert stopped_workers == ["runner-test"]

def test_run_worker_cleans_up_after_unexpected_processing_error(monkeypatch):
    shutdown_event = threading.Event()
    stopped_workers = []
    closed_sessions = []

    class FakeDB:
        def close(self):
            closed_sessions.append(True)

    def fail_processing(db, worker_id):
        shutdown_event.set()
        raise RuntimeError("Unexpected processing failure")

    monkeypatch.setattr(runner, "shutdown_event", shutdown_event)
    monkeypatch.setattr(runner, "SessionLocal", FakeDB)
    monkeypatch.setattr(runner, "get_worker_id", lambda: "runner-test")
    monkeypatch.setattr(runner, "install_signal_handlers", lambda: None)

    monkeypatch.setattr(
        runner,
        "register_worker",
        lambda *args, **kwargs: None,
    )
    monkeypatch.setattr(
        runner,
        "process_one_job",
        fail_processing,
    )
    monkeypatch.setattr(
        runner,
        "stop_worker",
        lambda db, worker_id: stopped_workers.append(worker_id),
    )

    runner.run_worker(poll_interval_seconds=0.01)

    assert stopped_workers == ["runner-test"]
    assert len(closed_sessions) == 3

def test_run_worker_closes_shutdown_session_when_stop_worker_fails(
    monkeypatch,
):
    shutdown_event = threading.Event()
    closed_sessions = []

    class FakeDB:
        def close(self):
            closed_sessions.append(True)

    def fail_stop_worker(db, worker_id):
        raise RuntimeError("Database unavailable during shutdown")

    monkeypatch.setattr(runner, "shutdown_event", shutdown_event)
    monkeypatch.setattr(runner, "SessionLocal", FakeDB)
    monkeypatch.setattr(runner, "get_worker_id", lambda: "runner-test")
    monkeypatch.setattr(runner, "install_signal_handlers", shutdown_event.set)

    monkeypatch.setattr(
        runner,
        "register_worker",
        lambda *args, **kwargs: None,
    )
    monkeypatch.setattr(
        runner,
        "stop_worker",
        fail_stop_worker,
    )

    runner.run_worker(poll_interval_seconds=0.01)

    assert len(closed_sessions) == 2


def test_process_one_job_preserves_state_when_heartbeat_thread_times_out(
    runner_db,
    monkeypatch,
):
    shutdown_event = threading.Event()
    unsafe_event = threading.Event()
    heartbeat_calls = []
    thread_instances = []

    class StuckHeartbeatThread:
        def __init__(self, *args, **kwargs):
            self.name = "stuck-heartbeat-test"
            self.started = False
            self.join_timeout = None
            thread_instances.append(self)
        

        def start(self):
            self.started = True

        def is_alive(self):
            return self.started

        def join(self, timeout=None):
            self.join_timeout = timeout

    monkeypatch.setattr(runner, "shutdown_event", shutdown_event)
    monkeypatch.setattr(runner, "unsafe_shutdown_event", unsafe_event)
    monkeypatch.setattr(
        runner.threading,
        "Thread",
        StuckHeartbeatThread,
    )
    monkeypatch.setattr(
        runner,
        "HEARTBEAT_THREAD_JOIN_TIMEOUT_SECONDS",
        0.01,
    )
    monkeypatch.setattr(
        runner,
        "update_worker_heartbeat",
        lambda worker_id, current_job_id=None: heartbeat_calls.append(
            (worker_id, current_job_id)
        ),
    )
    monkeypatch.setattr(
        runner,
        "execute_task",
        lambda task_name, payload: {"success": True},
    )

    job = create_test_job(runner_db)

    processed = runner.process_one_job(
        runner_db,
        "runner-test",
    )

    runner_db.refresh(job)

    attempt = runner_db.scalar(
        select(JobAttempt).where(JobAttempt.job_id == job.id)
    )

    assert processed is True
    assert job.status == "running"
    assert job.locked_by == "runner-test"
    assert job.lease_expires_at is not None

    assert attempt is not None
    assert attempt.status == "running"
    assert attempt.result is None

    assert heartbeat_calls == [
        ("runner-test", str(job.id)),
    ]

    assert len(thread_instances) == 1
    assert thread_instances[0].join_timeout == 0.01

    assert unsafe_event.is_set()
    assert shutdown_event.is_set()


def test_run_worker_skips_deregistration_after_unsafe_shutdown(
    monkeypatch,
):
    shutdown_event = threading.Event()
    unsafe_event = threading.Event()

    registered_workers = []
    stopped_workers = []
    sessions = []

    class FakeSession:
        def __init__(self):
            self.closed = False

        def close(self):
            self.closed = True

    def fake_session_local():
        session = FakeSession()
        sessions.append(session)
        return session

    def fake_register_worker(
        db,
        worker_id,
        hostname,
        process_id,
    ):
        registered_workers.append(worker_id)

    def fake_process_one_job(db, worker_id):
        unsafe_event.set()
        shutdown_event.set()
        return True

    def fake_stop_worker(db, worker_id):
        stopped_workers.append(worker_id)

    monkeypatch.setattr(runner, "SessionLocal", fake_session_local)
    monkeypatch.setattr(runner, "shutdown_event", shutdown_event)
    monkeypatch.setattr(runner, "unsafe_shutdown_event", unsafe_event)
    monkeypatch.setattr(runner, "install_signal_handlers", lambda: None)
    monkeypatch.setattr(runner, "get_worker_id", lambda: "runner-test")
    monkeypatch.setattr(runner.socket, "gethostname", lambda: "test-host")
    monkeypatch.setattr(runner.os, "getpid", lambda: 1234)
    monkeypatch.setattr(runner, "register_worker", fake_register_worker)
    monkeypatch.setattr(runner, "process_one_job", fake_process_one_job)
    monkeypatch.setattr(runner, "stop_worker", fake_stop_worker)

    runner.run_worker(poll_interval_seconds=0.01)

    assert registered_workers == ["runner-test"]
    assert stopped_workers == []
    assert len(sessions) == 2
    assert all(session.closed for session in sessions)
    assert unsafe_event.is_set()
    assert shutdown_event.is_set()

@pytest.mark.parametrize(
    "poll_interval_seconds",
    [
        0,
        -1,
        float("nan"),
        float("inf"),
        float("-inf"),
    ],
)
def test_run_worker_rejects_invalid_poll_intervals(
    poll_interval_seconds,
):
    with pytest.raises(ValueError):
        runner.run_worker(
            poll_interval_seconds=poll_interval_seconds,
        )

def test_heartbeat_loop_stops_after_ownership_loss(monkeypatch):
    class FakeDB:
        closed = False

        def close(self):
            self.closed = True

    class FakeStopEvent:
        def wait(self, timeout):
            return False

        def is_set(self):
            return False

    db = FakeDB()
    ownership_lost_event = threading.Event()
    stop_event = FakeStopEvent()
    renewal_calls = []

    def fail_renewal(**kwargs):
        renewal_calls.append(kwargs)
        raise runner.JobOwnershipError("Job ownership lost")

    monkeypatch.setattr(
        runner,
        "SessionLocal",
        lambda: db,
    )
    monkeypatch.setattr(
        runner,
        "renew_job_lease",
        fail_renewal,
    )

    runner.heartbeat_loop(
        job_id=__import__("uuid").uuid4(),
        worker_id="runner-test",
        lease_seconds=3,
        stop_event=stop_event,
        ownership_lost_event=ownership_lost_event,
    )

    assert len(renewal_calls) == 1
    assert ownership_lost_event.is_set()
    assert db.closed is True


def test_heartbeat_loop_continues_after_transient_renewal_error(
    monkeypatch,
):
    class FakeDB:
        closed = False

        def close(self):
            self.closed = True

    class FakeStopEvent:
        def __init__(self):
            self.wait_calls = 0

        def wait(self, timeout):
            self.wait_calls += 1
            return self.wait_calls > 1

        def is_set(self):
            return False

    db = FakeDB()
    stop_event = FakeStopEvent()
    ownership_lost_event = threading.Event()
    renewal_calls = []
    worker_heartbeat_calls = []

    def fail_renewal(**kwargs):
        renewal_calls.append(kwargs)
        raise RuntimeError("Temporary database failure")

    def record_worker_heartbeat(worker_id, current_job_id=None):
        worker_heartbeat_calls.append(
            (worker_id, current_job_id)
        )

    monkeypatch.setattr(
        runner,
        "SessionLocal",
        lambda: db,
    )
    monkeypatch.setattr(
        runner,
        "renew_job_lease",
        fail_renewal,
    )
    monkeypatch.setattr(
        runner,
        "update_worker_heartbeat",
        record_worker_heartbeat,
    )

    runner.heartbeat_loop(
        job_id=__import__("uuid").uuid4(),
        worker_id="runner-test",
        lease_seconds=3,
        stop_event=stop_event,
        ownership_lost_event=ownership_lost_event,
    )

    assert len(renewal_calls) == 1
    assert ownership_lost_event.is_set() is False
    assert worker_heartbeat_calls == [
        ("runner-test", str(renewal_calls[0]["job_id"]))
    ]
    assert db.closed is True
    assert stop_event.wait_calls == 2