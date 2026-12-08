
from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Job, JobAttempt
from app.models.queue import Queue

LEASE_EXPIRED_ERROR = "Worker lease expired; execution outcome is unknown."


def utc_now() -> datetime:
    return datetime.now(UTC)


def as_utc(value: datetime) -> datetime:
    """Normalize database datetimes to timezone-aware UTC."""
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


class JobNotFoundError(Exception):
    pass


class JobOwnershipError(Exception):
    pass


def _retry_delay(
    attempts: int,
    base_delay_seconds: int,
    max_delay_seconds: int,
) -> int:
    return min(
        base_delay_seconds * (2 ** (attempts - 1)),
        max_delay_seconds,
    )


def recover_expired_jobs(
    db: Session,
    limit: int = 100,
    base_delay_seconds: int = 5,
    max_delay_seconds: int = 300,
) -> int:
    """Recover jobs whose worker leases have expired."""

    if limit <= 0:
        raise ValueError("limit must be positive")

    if base_delay_seconds <= 0 or max_delay_seconds <= 0:
        raise ValueError("Retry delays must be positive")

    now = utc_now()

    statement = (
        select(Job)
        .where(
            Job.status == "running",
            Job.lease_expires_at <= now,
        )
        .order_by(Job.lease_expires_at.asc())
        .limit(limit)
        .with_for_update(skip_locked=True)
    )

    try:
        expired_jobs = list(db.scalars(statement).all())

        for job in expired_jobs:
            attempt = db.scalar(
                select(JobAttempt)
                .where(
                    JobAttempt.job_id == job.id,
                    JobAttempt.attempt_number == job.attempts,
                )
                .with_for_update()
            )

            if attempt is None:
                raise RuntimeError(
                    f"Execution attempt missing for job {job.id}"
                )

            attempt.status = "failed"
            attempt.finished_at = now
            attempt.error_message = LEASE_EXPIRED_ERROR
            attempt.duration_ms = max(
                0,
                int(
                    (
                        now - as_utc(attempt.started_at)
                    ).total_seconds()
                    * 1000
                ),
            )

            job.last_error = LEASE_EXPIRED_ERROR
            job.locked_by = None
            job.lease_expires_at = None
            job.updated_at = now
            job.version += 1

            if job.attempts < job.max_attempts:
                delay = _retry_delay(
                    job.attempts,
                    base_delay_seconds,
                    max_delay_seconds,
                )
                job.status = "retrying"
                job.run_at = now + timedelta(seconds=delay)
            else:
                job.status = "dead_letter"

        if expired_jobs:
            db.commit()

        return len(expired_jobs)

    except Exception:
        db.rollback()
        raise


def claim_next_job(
    db: Session,
    worker_id: str,
    lease_seconds: int = 60,
) -> Job | None:
    """
    Claim an eligible job while synchronizing with queue pause operations.

    Shared queue locks allow concurrent workers to claim from the same
    active queue while preventing pause operations from racing with claims.
    """

    if not worker_id.strip():
        raise ValueError("worker_id cannot be blank")

    if lease_seconds <= 0:
        raise ValueError("lease_seconds must be positive")

    recover_expired_jobs(db)

    now = utc_now()

    paused_queues = select(Queue.queue_name).where(
        Queue.is_paused.is_(True)
    )

    candidates = db.execute(
        select(Job.id, Job.queue_name)
        .where(
            Job.status.in_(["pending", "retrying"]),
            Job.run_at <= now,
            Job.attempts < Job.max_attempts,
            ~Job.queue_name.in_(paused_queues),
        )
        .order_by(
            Job.priority.desc(),
            Job.run_at.asc(),
            Job.created_at.asc(),
            Job.id.asc(),
        )
        .limit(100)
    ).all()

    try:
        for job_id, queue_name in candidates:
            # Shared lock: concurrent claims are allowed, but queue
            # pause/resume updates must wait for this transaction.
            queue = db.scalar(
                select(Queue)
                .where(Queue.queue_name == queue_name)
                .execution_options(populate_existing=True)
                .with_for_update(read=True)
            )

            if queue is None or queue.is_paused:
                continue

            # Lock the individual job. Skip it if another worker
            # has already claimed it.
            job = db.scalar(
                select(Job)
                .where(
                    Job.id == job_id,
                    Job.status.in_(["pending", "retrying"]),
                    Job.run_at <= now,
                    Job.attempts < Job.max_attempts,
                )
                .execution_options(populate_existing=True)
                .with_for_update(skip_locked=True)
            )

            if job is None:
                continue

            job.status = "running"
            job.locked_by = worker_id
            job.lease_expires_at = now + timedelta(
                seconds=lease_seconds
            )
            job.attempts += 1
            job.started_at = job.started_at or now
            job.updated_at = now
            job.version += 1

            attempt = JobAttempt(
                job_id=job.id,
                attempt_number=job.attempts,
                worker_id=worker_id,
                status="running",
                started_at=now,
            )

            db.add(attempt)
            db.commit()
            db.refresh(job)

            return job

        # Release any queue locks acquired while examining candidates.
        db.rollback()
        return None

    except Exception:
        db.rollback()
        raise


def _get_owned_running_job(
    db: Session,
    job_id: UUID,
    worker_id: str,
) -> Job:
    job = db.scalar(
        select(Job)
        .where(Job.id == job_id)
        .execution_options(populate_existing=True)
        .with_for_update()
    )

    if job is None:
        raise JobNotFoundError("Job not found")

    if job.status != "running" or job.locked_by != worker_id:
        raise JobOwnershipError(
            "Worker does not own this running job"
        )

    if (
        job.lease_expires_at is None
        or as_utc(job.lease_expires_at) <= utc_now()
    ):
        raise JobOwnershipError("Worker lease has expired")

    return job


def _get_current_attempt(
    db: Session,
    job: Job,
) -> JobAttempt:
    attempt = db.scalar(
        select(JobAttempt)
        .where(
            JobAttempt.job_id == job.id,
            JobAttempt.attempt_number == job.attempts,
        )
        .with_for_update()
    )

    if attempt is None:
        raise RuntimeError("Current execution attempt not found")

    return attempt


def complete_job(
    db: Session,
    job_id: UUID,
    worker_id: str,
    result: dict,
) -> Job:
    try:
        now = utc_now()

        job = _get_owned_running_job(db, job_id, worker_id)
        attempt = _get_current_attempt(db, job)

        duration_ms = max(
            0,
            int(
                (
                    now - as_utc(attempt.started_at)
                ).total_seconds()
                * 1000
            ),
        )

        attempt.status = "completed"
        attempt.finished_at = now
        attempt.result = result
        attempt.duration_ms = duration_ms

        job.status = "completed"
        job.completed_at = now
        job.updated_at = now
        job.locked_by = None
        job.lease_expires_at = None
        job.last_error = None
        job.version += 1

        db.commit()
        db.refresh(job)

        return job

    except Exception:
        db.rollback()
        raise

def fail_job(
    db: Session,
    job_id: UUID,
    worker_id: str,
    error_message: str,
    base_delay_seconds: int = 5,
    max_delay_seconds: int = 300,
    retryable: bool = True,
) -> Job:
    if base_delay_seconds <= 0 or max_delay_seconds <= 0:
        raise ValueError("Retry delays must be positive")

    try:
        now = utc_now()

        job = _get_owned_running_job(db, job_id, worker_id)
        attempt = _get_current_attempt(db, job)

        duration_ms = max(
            0,
            int(
                (
                    now - as_utc(attempt.started_at)
                ).total_seconds()
                * 1000
            ),
        )

        attempt.status = "failed"
        attempt.finished_at = now
        attempt.error_message = error_message[:5000]
        attempt.duration_ms = duration_ms

        job.last_error = error_message[:5000]
        job.updated_at = now
        job.locked_by = None
        job.lease_expires_at = None
        job.version += 1

        if retryable and job.attempts < job.max_attempts:
            delay = _retry_delay(
                job.attempts,
                base_delay_seconds,
                max_delay_seconds,
            )
            job.status = "retrying"
            job.run_at = now + timedelta(seconds=delay)
        else:
            job.status = "dead_letter"

        db.commit()
        db.refresh(job)

        return job

    except Exception:
        db.rollback()
        raise

def renew_job_lease(
    db: Session,
    job_id: UUID,
    worker_id: str,
    lease_seconds: int = 60,
) -> Job:
    if lease_seconds <= 0:
        raise ValueError("lease_seconds must be positive")

    try:
        job = _get_owned_running_job(db, job_id, worker_id)

        now = utc_now()
        job.lease_expires_at = now + timedelta(seconds=lease_seconds)
        job.updated_at = now
        job.version += 1

        db.commit()
        db.refresh(job)

        return job

    except Exception:
        db.rollback()
        raise