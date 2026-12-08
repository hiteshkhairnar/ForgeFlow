from concurrent.futures import ThreadPoolExecutor, TimeoutError
from datetime import UTC, datetime, timedelta
from threading import Barrier, Event, current_thread

import pytest
from sqlalchemy import event, select
from sqlalchemy.orm import Session

from app.db.session import SessionLocal, engine
from app.models import Job, JobAttempt
from app.models.queue import Queue
from app.models.worker import Worker
from app.schemas.job import JobCreate
from app.services.job_service import (
    DuplicateIdempotencyKeyError,
    create_job,
)
from app.services.queue_service import set_queue_paused
from app.services.worker_registry_service import register_worker
from app.services.worker_service import (
    LEASE_EXPIRED_ERROR,
    claim_next_job,
    recover_expired_jobs,
)


def test_two_workers_claim_different_jobs():
    # Fail closed: never run this PostgreSQL test against the development DB.
    if engine.dialect.name != "postgresql":
        pytest.fail("This concurrency test requires PostgreSQL.")

    if engine.url.database != "forgeflow_test":
        pytest.fail(
            "Safety check failed: this test may only run against "
            "'forgeflow_test'. Set DATABASE_URL before running pytest."
        )

    queue_name = "concurrency-test"
    job_ids = []
    queue_created = False

    setup = SessionLocal()

    try:
        existing_queue = setup.get(Queue, queue_name)

        if existing_queue is None:
            setup.add(Queue(queue_name=queue_name))
            setup.flush()
            queue_created = True

        now = datetime.now(UTC)

        jobs = [
            Job(
                task_name="demo.echo",
                queue_name=queue_name,
                payload={"worker_test": 1},
                priority=10,
                run_at=now - timedelta(seconds=5),
                max_attempts=3,
                attempts=0,
                status="pending",
            ),
            Job(
                task_name="demo.echo",
                queue_name=queue_name,
                payload={"worker_test": 2},
                priority=10,
                run_at=now - timedelta(seconds=5),
                max_attempts=3,
                attempts=0,
                status="pending",
            ),
        ]

        setup.add_all(jobs)
        setup.commit()

        for job in jobs:
            setup.refresh(job)
            job_ids.append(job.id)

    except Exception:
        setup.rollback()
        raise

    finally:
        setup.close()

    barrier = Barrier(2)

    def worker_claim(worker_id):
        session = SessionLocal()

        try:
            barrier.wait(timeout=10)
            job = claim_next_job(session, worker_id)
            return job.id if job else None
        finally:
            session.close()

    try:
        with ThreadPoolExecutor(max_workers=2) as executor:
            futures = [
                executor.submit(worker_claim, "concurrency-worker-1"),
                executor.submit(worker_claim, "concurrency-worker-2"),
            ]

            claimed_ids = [future.result(timeout=20) for future in futures]

        assert all(claimed_ids), "A worker failed to claim a job"
        assert len(set(claimed_ids)) == 2, "Both workers claimed the same job"
        assert set(claimed_ids) == set(job_ids)

        print("\nPOSTGRESQL CONCURRENCY TEST PASSED")
        print("Worker 1 claimed:", claimed_ids[0])
        print("Worker 2 claimed:", claimed_ids[1])

    finally:
        cleanup = SessionLocal()

        try:
            if job_ids:
                cleanup.query(Job).filter(Job.id.in_(job_ids)).delete(
                    synchronize_session=False
                )

            if queue_created:
                cleanup.query(Queue).filter(
                    Queue.queue_name == queue_name
                ).delete(synchronize_session=False)

            cleanup.commit()

        except Exception:
            cleanup.rollback()
            raise

        finally:
            cleanup.close()


def test_two_workers_cannot_claim_the_same_job():
    # Fail closed: never run this PostgreSQL test against the development DB.
    if engine.dialect.name != "postgresql":
        pytest.fail("This concurrency test requires PostgreSQL.")

    if engine.url.database != "forgeflow_test":
        pytest.fail(
            "Safety check failed: this test may only run against "
            "'forgeflow_test'. Set DATABASE_URL before running pytest."
        )

    queue_name = "single-job-concurrency-test"
    job_ids = []
    queue_created = False

    setup = SessionLocal()

    try:
        existing_queue = setup.get(Queue, queue_name)

        if existing_queue is None:
            setup.add(Queue(queue_name=queue_name))
            setup.flush()
            queue_created = True

        job = Job(
            task_name="demo.echo",
            queue_name=queue_name,
            payload={"worker_test": "single-job"},
            priority=10,
            run_at=datetime.now(UTC) - timedelta(seconds=5),
            max_attempts=3,
            attempts=0,
            status="pending",
        )

        setup.add(job)
        setup.commit()
        setup.refresh(job)
        job_ids.append(job.id)

    except Exception:
        setup.rollback()
        raise

    finally:
        setup.close()

    barrier = Barrier(2)

    def worker_claim(worker_id):
        session = SessionLocal()

        try:
            barrier.wait(timeout=10)
            claimed_job = claim_next_job(session, worker_id)
            return claimed_job.id if claimed_job else None
        finally:
            session.close()

    try:
        worker_ids = [
            "single-job-worker-1",
            "single-job-worker-2",
        ]

        with ThreadPoolExecutor(max_workers=2) as executor:
            futures = [
                executor.submit(worker_claim, worker_id)
                for worker_id in worker_ids
            ]

            claimed_ids = [
                future.result(timeout=20)
                for future in futures
            ]

        successful_claims = [
            claimed_id for claimed_id in claimed_ids if claimed_id is not None
        ]

        assert len(successful_claims) == 1, (
            f"Expected exactly one successful claim, got {claimed_ids}"
        )
        assert successful_claims[0] == job_ids[0]

        verification = SessionLocal()

        try:
            claimed_job = verification.get(Job, job_ids[0])

            assert claimed_job is not None
            assert claimed_job.status == "running"
            assert claimed_job.attempts == 1
            assert claimed_job.locked_by in worker_ids

            attempts = (
                verification.query(JobAttempt)
                .filter(JobAttempt.job_id == job_ids[0])
                .all()
            )

            assert len(attempts) == 1
            assert attempts[0].status == "running"
            assert attempts[0].worker_id == claimed_job.locked_by

        finally:
            verification.close()

        print("\nPOSTGRESQL SINGLE-JOB CONCURRENCY TEST PASSED")
        print("Claim results:", claimed_ids)
        print("Successful worker:", claimed_job.locked_by)

    finally:
        cleanup = SessionLocal()

        try:
            if job_ids:
                cleanup.query(JobAttempt).filter(
                    JobAttempt.job_id.in_(job_ids)
                ).delete(synchronize_session=False)

                cleanup.query(Job).filter(
                    Job.id.in_(job_ids)
                ).delete(synchronize_session=False)

            if queue_created:
                cleanup.query(Queue).filter(
                    Queue.queue_name == queue_name
                ).delete(synchronize_session=False)

            cleanup.commit()

        except Exception:
            cleanup.rollback()
            raise

        finally:
            cleanup.close()

def test_paused_queue_rejects_worker_claim():
    if engine.dialect.name != "postgresql":
        pytest.fail("This concurrency test requires PostgreSQL.")

    if engine.url.database != "forgeflow_test":
        pytest.fail(
            "Safety check failed: this test may only run against "
            "'forgeflow_test'. Set DATABASE_URL before running pytest."
        )

    queue_name = "paused-claim-test"
    job_id = None
    queue_created = False
    setup = SessionLocal()

    try:
        queue = setup.get(Queue, queue_name)

        if queue is None:
            queue = Queue(queue_name=queue_name, is_paused=True)
            setup.add(queue)
            queue_created = True
        else:
            queue.is_paused = True

        job = Job(
            task_name="demo.echo",
            queue_name=queue_name,
            payload={"test": "paused"},
            priority=5,
            run_at=datetime.now(UTC) - timedelta(seconds=5),
            max_attempts=3,
            attempts=0,
            status="pending",
        )

        setup.add(job)
        setup.commit()
        setup.refresh(job)
        job_id = job.id

        worker_session = SessionLocal()

        try:
            claimed_job = claim_next_job(
                worker_session,
                "paused-queue-worker",
            )

            assert claimed_job is None
        finally:
            worker_session.close()

        verification = SessionLocal()

        try:
            persisted_job = verification.get(Job, job_id)

            assert persisted_job is not None
            assert persisted_job.status == "pending"
            assert persisted_job.attempts == 0
        finally:
            verification.close()

    finally:
        cleanup = SessionLocal()

        try:
            if job_id is not None:
                cleanup.query(JobAttempt).filter(
                    JobAttempt.job_id == job_id
                ).delete(synchronize_session=False)

                cleanup.query(Job).filter(
                    Job.id == job_id
                ).delete(synchronize_session=False)

            if queue_created:
                cleanup.query(Queue).filter(
                    Queue.queue_name == queue_name
                ).delete(synchronize_session=False)

            cleanup.commit()
        except Exception:
            cleanup.rollback()
            raise
        finally:
            cleanup.close()
            setup.close()


def test_resumed_queue_allows_worker_claim():
    if engine.dialect.name != "postgresql":
        pytest.fail("This concurrency test requires PostgreSQL.")

    if engine.url.database != "forgeflow_test":
        pytest.fail(
            "Safety check failed: this test may only run against "
            "'forgeflow_test'. Set DATABASE_URL before running pytest."
        )

    queue_name = "resumed-claim-test"
    job_id = None
    queue_created = False
    setup = SessionLocal()

    try:
        queue = setup.get(Queue, queue_name)

        if queue is None:
            queue = Queue(queue_name=queue_name, is_paused=True)
            setup.add(queue)
            queue_created = True
        else:
            queue.is_paused = True

        job = Job(
            task_name="demo.echo",
            queue_name=queue_name,
            payload={"test": "resumed"},
            priority=5,
            run_at=datetime.now(UTC) - timedelta(seconds=5),
            max_attempts=3,
            attempts=0,
            status="pending",
        )

        setup.add(job)
        setup.commit()
        setup.refresh(job)
        job_id = job.id

        set_queue_paused(setup, queue_name, False)

        worker_session = SessionLocal()

        try:
            claimed_job = claim_next_job(
                worker_session,
                "resumed-queue-worker",
            )

            assert claimed_job is not None
            assert claimed_job.id == job_id
            assert claimed_job.status == "running"
            assert claimed_job.locked_by == "resumed-queue-worker"
        finally:
            worker_session.close()

    finally:
        cleanup = SessionLocal()

        try:
            if job_id is not None:
                cleanup.query(JobAttempt).filter(
                    JobAttempt.job_id == job_id
                ).delete(synchronize_session=False)

                cleanup.query(Job).filter(
                    Job.id == job_id
                ).delete(synchronize_session=False)

            if queue_created:
                cleanup.query(Queue).filter(
                    Queue.queue_name == queue_name
                ).delete(synchronize_session=False)

            cleanup.commit()
        except Exception:
            cleanup.rollback()
            raise
        finally:
            cleanup.close()
            setup.close()


def test_pausing_queue_waits_for_active_shared_lock():
    if engine.dialect.name != "postgresql":
        pytest.fail("This concurrency test requires PostgreSQL.")

    if engine.url.database != "forgeflow_test":
        pytest.fail(
            "Safety check failed: this test may only run against "
            "'forgeflow_test'. Set DATABASE_URL before running pytest."
        )

    queue_name = "queue-lock-wait-test"
    queue_created = False
    setup = SessionLocal()
    lock_session = None

    try:
        queue = setup.get(Queue, queue_name)

        if queue is None:
            queue = Queue(queue_name=queue_name, is_paused=False)
            setup.add(queue)
            queue_created = True
        else:
            queue.is_paused = False

        setup.commit()

        # Hold the same shared row lock used by worker claims.
        lock_session = SessionLocal()
        locked_queue = lock_session.scalar(
            select(Queue)
            .where(Queue.queue_name == queue_name)
            .with_for_update(read=True)
        )

        assert locked_queue is not None

        pause_started = Event()

        def pause_queue():
            pause_session = SessionLocal()

            try:
                pause_started.set()
                return set_queue_paused(
                    pause_session,
                    queue_name,
                    True,
                )
            finally:
                pause_session.close()

        with ThreadPoolExecutor(max_workers=1) as executor:
            pause_future = executor.submit(pause_queue)

            assert pause_started.wait(timeout=5)

            # The pause operation must wait while the shared lock is held.
            with pytest.raises(TimeoutError):
                pause_future.result(timeout=0.5)

            # Releasing the shared lock allows the exclusive lock to proceed.
            lock_session.commit()

            paused_queue = pause_future.result(timeout=10)

            assert paused_queue.queue_name == queue_name
            assert paused_queue.is_paused is True

        verification = SessionLocal()

        try:
            persisted_queue = verification.get(Queue, queue_name)

            assert persisted_queue is not None
            assert persisted_queue.is_paused is True
        finally:
            verification.close()

    finally:
        if lock_session is not None:
            lock_session.rollback()
            lock_session.close()

        cleanup = SessionLocal()

        try:
            if queue_created:
                cleanup.query(Queue).filter(
                    Queue.queue_name == queue_name
                ).delete(synchronize_session=False)

            cleanup.commit()
        except Exception:
            cleanup.rollback()
            raise
        finally:
            cleanup.close()
            setup.close()

def test_concurrent_worker_registration_creates_one_worker():
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    worker_id = "concurrent-registration-test"
    barrier = Barrier(2)

    # Remove any leftover record from a previous test run.
    with SessionLocal() as db:
        db.query(Worker).filter(
            Worker.worker_id == worker_id
        ).delete()
        db.commit()

    def synchronize_before_flush(session, flush_context, instances):
        if any(
            isinstance(obj, Worker) and obj.worker_id == worker_id
            for obj in session.new
        ):
            barrier.wait(timeout=10)

    def register(hostname, process_id):
        with SessionLocal() as db:
            worker = register_worker(
                db,
                worker_id=worker_id,
                hostname=hostname,
                process_id=process_id,
            )
            return (
                worker.worker_id,
                worker.hostname,
                worker.process_id,
            )

    event.listen(Session, "before_flush", synchronize_before_flush)

    try:
        with ThreadPoolExecutor(max_workers=2) as executor:
            first = executor.submit(
                register, "concurrent-host-one", 1001
            )
            second = executor.submit(
                register, "concurrent-host-two", 1002
            )

            results = [
                first.result(timeout=20),
                second.result(timeout=20),
            ]
    finally:
        event.remove(Session, "before_flush", synchronize_before_flush)

    assert all(result[0] == worker_id for result in results)

    with SessionLocal() as db:
        workers = db.scalars(
            select(Worker).where(Worker.worker_id == worker_id)
        ).all()

        assert len(workers) == 1

        worker = workers[0]
        assert worker.status == "active"
        assert worker.current_job_id is None
        assert worker.stopped_at is None
        assert (
            worker.hostname,
            worker.process_id,
        ) in {
            ("concurrent-host-one", 1001),
            ("concurrent-host-two", 1002),
        }

def test_concurrent_recovery_skips_job_locked_by_another_worker():
    if engine.dialect.name != "postgresql":
        pytest.fail("This concurrency test requires PostgreSQL.")

    if engine.url.database != "forgeflow_test":
        pytest.fail(
            "Safety check failed: this test may only run against "
            "'forgeflow_test'. Set DATABASE_URL before running pytest."
        )

    now = datetime.now(UTC)
    job_id = None
    first_has_lock = Event()
    release_first = Event()

    setup = SessionLocal()

    try:
        job = Job(
            task_name="demo.echo",
            queue_name="recovery-concurrency-test",
            payload={"test": "expired-recovery"},
            status="running",
            priority=5,
            run_at=now - timedelta(minutes=2),
            max_attempts=3,
            attempts=1,
            locked_by="expired-worker",
            lease_expires_at=now - timedelta(seconds=30),
            started_at=now - timedelta(minutes=1),
        )

        setup.add(job)
        setup.flush()

        attempt = JobAttempt(
            job_id=job.id,
            attempt_number=1,
            worker_id="expired-worker",
            status="running",
            started_at=now - timedelta(minutes=1),
        )

        setup.add(attempt)
        setup.commit()
        setup.refresh(job)
        job_id = job.id

    except Exception:
        setup.rollback()
        raise

    finally:
        setup.close()

    def pause_first_recovery(
        connection,
        cursor,
        statement,
        parameters,
        context,
        executemany,
    ):
        sql = statement.lower()

        if (
            current_thread().name.startswith("recovery-first")
            and "jobs" in sql
            and "for update" in sql
        ):
            first_has_lock.set()

            if not release_first.wait(timeout=15):
                raise TimeoutError(
                    "Timed out waiting to release the first recovery"
                )

    event.listen(engine, "after_cursor_execute", pause_first_recovery)

    try:
        with ThreadPoolExecutor(
            max_workers=1,
            thread_name_prefix="recovery-first",
        ) as first_executor:
           
            def first_recovery():
                with SessionLocal() as db:
                    return recover_expired_jobs(db)

            first_future = first_executor.submit(first_recovery)

            assert first_has_lock.wait(timeout=10), (
                "First recovery did not acquire the expired job lock"
            )

            with ThreadPoolExecutor(max_workers=1) as second_executor:
                def second_recovery():
                    with SessionLocal() as db:
                        return recover_expired_jobs(db)

                second_future = second_executor.submit(second_recovery)
                second_count = second_future.result(timeout=10)

            release_first.set()
            first_count = first_future.result(timeout=10)

        assert first_count == 1
        assert second_count == 0

        verification = SessionLocal()

        try:
            recovered_job = verification.get(Job, job_id)
            recovered_attempt = verification.scalar(
                select(JobAttempt).where(
                    JobAttempt.job_id == job_id,
                    JobAttempt.attempt_number == 1,
                )
            )

            assert recovered_job is not None
            assert recovered_attempt is not None

            assert recovered_job.status == "retrying"
            assert recovered_job.attempts == 1
            assert recovered_job.max_attempts == 3
            assert recovered_job.locked_by is None
            assert recovered_job.lease_expires_at is None
            assert recovered_job.last_error == LEASE_EXPIRED_ERROR
            assert recovered_job.version == 2

            assert recovered_attempt.status == "failed"
            assert recovered_attempt.finished_at is not None
            assert recovered_attempt.error_message == LEASE_EXPIRED_ERROR
            assert recovered_attempt.duration_ms is not None
            assert recovered_attempt.duration_ms >= 0

        finally:
            verification.close()

    finally:
        release_first.set()
        event.remove(engine, "after_cursor_execute", pause_first_recovery)

        cleanup = SessionLocal()

        try:
            if job_id is not None:
                cleanup.query(JobAttempt).filter(
                    JobAttempt.job_id == job_id
                ).delete(synchronize_session=False)

                cleanup.query(Job).filter(
                    Job.id == job_id
                ).delete(synchronize_session=False)

            cleanup.commit()

        except Exception:
            cleanup.rollback()
            raise

        finally:
            cleanup.close()


def test_concurrent_job_creation_with_same_idempotency_key():
    if engine.dialect.name != "postgresql":
        pytest.fail("This concurrency test requires PostgreSQL.")

    if engine.url.database != "forgeflow_test":
        pytest.fail(
            "Safety check failed: this test may only run against "
            "'forgeflow_test'. Set DATABASE_URL before running pytest."
        )

    queue_name = "idempotency-concurrency-test"
    idempotency_key = "concurrent-idempotency-test"
    queue_created = False

    setup = SessionLocal()

    try:
        # Remove leftovers from an earlier interrupted test.
        setup.query(Job).filter(
            Job.idempotency_key == idempotency_key
        ).delete(synchronize_session=False)

        queue = setup.get(Queue, queue_name)

        if queue is None:
            setup.add(Queue(queue_name=queue_name))
            queue_created = True

        setup.commit()

    except Exception:
        setup.rollback()
        raise

    finally:
        setup.close()

    barrier = Barrier(2)

    def synchronize_job_inserts(
        session,
        flush_context,
        instances,
    ):
        if any(
            isinstance(obj, Job)
            and obj.idempotency_key == idempotency_key
            for obj in session.new
        ):
            barrier.wait(timeout=10)

    def create_concurrently():
        with SessionLocal() as db:
            job_data = JobCreate(
                task_name="demo.echo",
                queue_name=queue_name,
                payload={"test": "concurrent-idempotency"},
                priority=5,
                run_at=datetime.now(UTC),
                max_attempts=3,
                idempotency_key=idempotency_key,
            )

            try:
                job = create_job(db, job_data)
                return ("created", str(job.id))

            except DuplicateIdempotencyKeyError:
                return ("duplicate", None)

    event.listen(Session, "before_flush", synchronize_job_inserts)

    try:
        with ThreadPoolExecutor(max_workers=2) as executor:
            futures = [
                executor.submit(create_concurrently)
                for _ in range(2)
            ]

            results = [
                future.result(timeout=20)
                for future in futures
            ]

        assert sum(
            result[0] == "created" for result in results
        ) == 1

        assert sum(
            result[0] == "duplicate" for result in results
        ) == 1

        verification = SessionLocal()

        try:
            jobs = verification.scalars(
                select(Job).where(
                    Job.idempotency_key == idempotency_key
                )
            ).all()

            assert len(jobs) == 1
            assert jobs[0].queue_name == queue_name
            assert jobs[0].status == "pending"

        finally:
            verification.close()

    finally:
        event.remove(
            Session,
            "before_flush",
            synchronize_job_inserts,
        )

        cleanup = SessionLocal()

        try:
            cleanup.query(Job).filter(
                Job.idempotency_key == idempotency_key
            ).delete(synchronize_session=False)

            if queue_created:
                cleanup.query(Queue).filter(
                    Queue.queue_name == queue_name
                ).delete(synchronize_session=False)

            cleanup.commit()

        except Exception:
            cleanup.rollback()
            raise

        finally:
            cleanup.close()
