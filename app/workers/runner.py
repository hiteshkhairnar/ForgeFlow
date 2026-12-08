import logging
import math
import os
import signal
import socket
import threading
import time
from uuid import UUID

from sqlalchemy.orm import Session

from app.db.session import SessionLocal
from app.services.worker_registry_service import (
    record_worker_heartbeat,
    register_worker,
    stop_worker,
)
from app.services.worker_service import (
    JobNotFoundError,
    JobOwnershipError,
    claim_next_job,
    complete_job,
    fail_job,
    renew_job_lease,
)
from app.workers.tasks import PermanentTaskError, execute_task

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(message)s",
)

logger = logging.getLogger(__name__)

LEASE_SECONDS = 60
IDLE_HEARTBEAT_INTERVAL_SECONDS = 15
HEARTBEAT_THREAD_JOIN_TIMEOUT_SECONDS = 12

shutdown_event = threading.Event()
unsafe_shutdown_event = threading.Event()


def get_worker_id() -> str:
    hostname = socket.gethostname()
    process_id = os.getpid()
    return f"{hostname}-{process_id}"


def handle_shutdown_signal(signum, frame) -> None:
    """Request a graceful worker shutdown."""
    logger.info(
        "Received shutdown signal %s. Finishing current work before exit.",
        signum,
    )
    shutdown_event.set()


def install_signal_handlers() -> None:
    """Install shutdown handlers when running in the main thread."""

    if threading.current_thread() is not threading.main_thread():
        logger.warning(
            "Worker started outside the main thread. "
            "Signal handlers were not installed."
        )
        return

    signal.signal(signal.SIGINT, handle_shutdown_signal)
    signal.signal(signal.SIGTERM, handle_shutdown_signal)


def update_worker_heartbeat(
    worker_id: str,
    current_job_id: str | None = None,
) -> None:
    db = SessionLocal()

    try:
        record_worker_heartbeat(
            db,
            worker_id,
            current_job_id,
        )
    finally:
        db.close()


def heartbeat_loop(
    job_id: UUID,
    worker_id: str,
    lease_seconds: int,
    stop_event: threading.Event,
    ownership_lost_event: threading.Event,
) -> None:
    """Renew the job lease and worker heartbeat while executing a job."""

    heartbeat_interval = max(1, lease_seconds // 3)

    while not stop_event.wait(heartbeat_interval):
        db = SessionLocal()

        try:
            renew_job_lease(
                db=db,
                job_id=job_id,
                worker_id=worker_id,
                lease_seconds=lease_seconds,
            )

            logger.info("Lease renewed for job %s", job_id)

        except JobOwnershipError:
            ownership_lost_event.set()

            logger.exception(
                "Worker %s lost ownership of job %s",
                worker_id,
                job_id,
            )
            break

        except Exception:
            logger.exception(
                "Heartbeat failed for job %s",
                job_id,
            )

        finally:
            db.close()

        if stop_event.is_set():
            break

        try:
            update_worker_heartbeat(
                worker_id,
                str(job_id),
            )
        except Exception:
            logger.exception(
                "Worker registry heartbeat failed for %s",
                worker_id,
            )


def stop_heartbeat_thread(
    heartbeat_thread: threading.Thread,
    stop_event: threading.Event,
) -> bool:
    """Stop the heartbeat thread within a bounded period."""

    stop_event.set()

    if not heartbeat_thread.is_alive():
        return True

    heartbeat_thread.join(
        timeout=HEARTBEAT_THREAD_JOIN_TIMEOUT_SECONDS,
    )

    if heartbeat_thread.is_alive():
        logger.critical(
            "Heartbeat thread %s did not stop within %.1f seconds. "
            "The current job will remain unresolved and worker cleanup "
            "will be deferred.",
            heartbeat_thread.name,
            HEARTBEAT_THREAD_JOIN_TIMEOUT_SECONDS,
        )

        unsafe_shutdown_event.set()
        shutdown_event.set()
        return False

    return True


def process_one_job(
    db: Session,
    worker_id: str,
) -> bool:
    """Claim and execute one job with automatic lease renewal."""

    job = claim_next_job(
        db,
        worker_id,
        lease_seconds=LEASE_SECONDS,
    )

    if job is None:
        return False

    job_id: UUID = job.id
    task_name = job.task_name
    payload = job.payload

    logger.info(
        "Worker %s claimed job %s (%s)",
        worker_id,
        job_id,
        task_name,
    )

    stop_event = threading.Event()
    ownership_lost_event = threading.Event()

    heartbeat_thread = threading.Thread(
        target=heartbeat_loop,
        args=(
            job_id,
            worker_id,
            LEASE_SECONDS,
            stop_event,
            ownership_lost_event,
        ),
        name=f"heartbeat-{worker_id}",
        daemon=True,
    )

    heartbeat_started = False
    heartbeat_stopped = True
    job_state_resolved = False

    try:
        try:
            update_worker_heartbeat(
                worker_id,
                str(job_id),
            )
        except Exception:
            logger.exception(
                "Could not update worker registry for %s",
                worker_id,
            )

        task_error = None
        result = None

        try:
            heartbeat_thread.start()
            heartbeat_started = True

            try:
                result = execute_task(task_name, payload)

            except Exception as exc:
                task_error = exc
                logger.exception(
                    "Job %s execution failed",
                    job_id,
                )

        finally:
            if heartbeat_started:
                heartbeat_stopped = stop_heartbeat_thread(
                    heartbeat_thread,
                    stop_event,
                )
            else:
                stop_event.set()

        if not heartbeat_stopped:
            logger.error(
                "Job %s will not be committed because its heartbeat "
                "thread did not terminate.",
                job_id,
            )
            return True

        if ownership_lost_event.is_set():
            logger.error(
                "Job %s finished without ownership. "
                "Result will not be committed by this worker.",
                job_id,
            )
            job_state_resolved = True
            return True

        if task_error is not None:
            try:
                fail_job(
                    db=db,
                    job_id=job_id,
                    worker_id=worker_id,
                    error_message=str(task_error),
                    retryable=not isinstance(
                        task_error,
                        PermanentTaskError,
                    ),
                )

                job_state_resolved = True

                logger.info(
                    "Failure recorded for job %s (retryable=%s)",
                    job_id,
                    not isinstance(task_error, PermanentTaskError),
                )

            except (JobNotFoundError, JobOwnershipError):
                logger.exception(
                    "Could not record failure for job %s",
                    job_id,
                )
                job_state_resolved = True

        else:
            try:
                complete_job(
                    db=db,
                    job_id=job_id,
                    worker_id=worker_id,
                    result=result,
                )

                job_state_resolved = True

                logger.info("Job %s completed successfully", job_id)

            except (JobNotFoundError, JobOwnershipError):
                logger.exception(
                    "Could not complete job %s",
                    job_id,
                )
                job_state_resolved = True

        return True

    finally:
        stop_event.set()

        if job_state_resolved:
            try:
                update_worker_heartbeat(worker_id, None)
            except Exception:
                logger.exception(
                    "Could not clear current job for worker %s",
                    worker_id,
                )
        else:
            logger.error(
                "Job %s remains unresolved. Preserving worker registry "
                "state until lease recovery.",
                job_id,
            )


def run_worker(
    poll_interval_seconds: float = 2.0,
) -> None:
    """Register and continuously run a PostgreSQL-backed worker."""

    try:
        valid_poll_interval = (
            not isinstance(poll_interval_seconds, bool)
            and isinstance(poll_interval_seconds, (int, float))
            and math.isfinite(poll_interval_seconds)
            and poll_interval_seconds > 0
        )
    except OverflowError:
        valid_poll_interval = False

    if not valid_poll_interval:
        raise ValueError(
            "poll_interval_seconds must be a finite positive number"
        )

    shutdown_event.clear()
    unsafe_shutdown_event.clear()
    install_signal_handlers()

    worker_id = get_worker_id()
    hostname = socket.gethostname()
    process_id = os.getpid()

    db = SessionLocal()

    try:
        register_worker(
            db,
            worker_id,
            hostname,
            process_id,
        )
    finally:
        db.close()

    logger.info("Starting ForgeFlow worker: %s", worker_id)

    last_idle_heartbeat = 0.0

    try:
        while not shutdown_event.is_set():
            db = SessionLocal()
            processing_failed = False

            try:
                found_job = process_one_job(db, worker_id)

            except Exception:
                logger.exception("Unexpected worker error")
                processing_failed = True

            finally:
                db.close()

            if unsafe_shutdown_event.is_set():
                break

            if processing_failed:
                shutdown_event.wait(poll_interval_seconds)
                continue

            if not found_job:
                now = time.monotonic()

                if (
                    now - last_idle_heartbeat
                    >= IDLE_HEARTBEAT_INTERVAL_SECONDS
                ):
                    try:
                        update_worker_heartbeat(worker_id, None)
                        last_idle_heartbeat = time.monotonic()

                    except Exception:
                        logger.exception(
                            "Could not update idle worker heartbeat"
                        )

                shutdown_event.wait(poll_interval_seconds)

    finally:
        logger.info("Worker %s shutting down", worker_id)

        if unsafe_shutdown_event.is_set():
            logger.critical(
                "Worker %s has an unresolved heartbeat thread. "
                "Skipping clean worker deregistration so lease recovery "
                "can reconcile its unfinished job.",
                worker_id,
            )

        else:
            db = SessionLocal()

            try:
                stop_worker(db, worker_id)
                logger.info(
                    "Worker %s marked as stopped",
                    worker_id,
                )

            except Exception:
                logger.exception(
                    "Could not mark worker %s as stopped",
                    worker_id,
                )

            finally:
                db.close()
