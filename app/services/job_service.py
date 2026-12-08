
from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import func, literal, select, union_all
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import Job
from app.models.job_attempt import JobAttempt
from app.schemas.job import JobCreate
from app.services.queue_service import ensure_queue

MAX_JOB_ATTEMPTS = 20
DEFAULT_PAGE_SIZE = 20
MAX_PAGE_SIZE = 100


class DuplicateIdempotencyKeyError(Exception):
    pass


class JobNotFoundError(Exception):
    pass


class InvalidJobStateError(Exception):
    pass


def _validate_pagination(limit: int, offset: int) -> None:
    if not 1 <= limit <= MAX_PAGE_SIZE:
        raise ValueError(
            f"limit must be between 1 and {MAX_PAGE_SIZE}"
        )

    if offset < 0:
        raise ValueError("offset cannot be negative")


def create_job(db: Session, job_data: JobCreate) -> Job:
    """Create a job and its queue record atomically."""

    try:
        ensure_queue(db, job_data.queue_name)

        job = Job(**job_data.model_dump())
        db.add(job)

        db.commit()
        db.refresh(job)

        return job

    except IntegrityError as exc:
        db.rollback()

        if _is_idempotency_constraint_violation(exc):
            raise DuplicateIdempotencyKeyError(
                "A job with this idempotency key already exists"
            ) from exc

        raise

    except Exception:
        db.rollback()
        raise

def _is_idempotency_constraint_violation(
    exc: IntegrityError,
) -> bool:
    """Return whether the violated constraint is the idempotency key."""

    original_error = exc.orig

    diagnostic = getattr(original_error, "diag", None)
    constraint_name = getattr(diagnostic, "constraint_name", None)

    if constraint_name is not None:
        return constraint_name == "uq_jobs_idempotency_key"

    error_message = str(original_error)

    return (
        "UNIQUE constraint failed: jobs.idempotency_key"
        in error_message
    )

def get_job(db: Session, job_id: UUID) -> Job | None:
    return db.get(Job, job_id)


def list_jobs(
    db: Session,
    limit: int = DEFAULT_PAGE_SIZE,
    offset: int = 0,
) -> tuple[list[Job], int]:
    _validate_pagination(limit, offset)

    statement = (
        select(Job)
        .order_by(Job.created_at.desc(), Job.id.desc())
        .limit(limit)
        .offset(offset)
    )

    jobs = list(db.scalars(statement).all())

    total = (
        db.scalar(select(func.count()).select_from(Job)) or 0
    )

    return jobs, total


def cancel_job(db: Session, job_id: UUID) -> Job:
    """Cancel a job that has not started running."""

    try:
        job = db.scalar(
            select(Job)
            .where(Job.id == job_id)
            .with_for_update()
        )

        if job is None:
            raise JobNotFoundError("Job not found")

        if job.status not in {"pending", "retrying"}:
            raise InvalidJobStateError(
                f"Cannot cancel a job with status '{job.status}'"
            )

        job.status = "cancelled"
        job.updated_at = datetime.now(UTC)
        job.version += 1

        db.commit()
        db.refresh(job)

        return job

    except Exception:
        db.rollback()
        raise


def manually_retry_job(db: Session, job_id: UUID) -> Job:
    """Allow a dead-letter job one additional configured attempt."""

    try:
        job = db.scalar(
            select(Job)
            .where(Job.id == job_id)
            .with_for_update()
        )

        if job is None:
            raise JobNotFoundError("Job not found")

        if job.status != "dead_letter":
            raise InvalidJobStateError(
                "Only dead-letter jobs can be manually retried"
            )

        if job.max_attempts >= MAX_JOB_ATTEMPTS:
            raise InvalidJobStateError(
                f"Manual retry limit reached ({MAX_JOB_ATTEMPTS} attempts)"
            )

        now = datetime.now(UTC)

        job.max_attempts += 1
        job.status = "pending"
        job.run_at = now
        job.last_error = None
        job.locked_by = None
        job.lease_expires_at = None
        job.completed_at = None
        job.updated_at = now
        job.version += 1

        db.commit()
        db.refresh(job)

        return job

    except Exception:
        db.rollback()
        raise


def list_job_attempts(
    db: Session,
    job_id: UUID,
) -> list[JobAttempt]:
    job = db.get(Job, job_id)

    if job is None:
        raise JobNotFoundError("Job not found")

    return list(
        db.scalars(
            select(JobAttempt)
            .where(JobAttempt.job_id == job_id)
            .order_by(JobAttempt.attempt_number.asc())
        ).all()
    )


def list_dead_letter_jobs(
    db: Session,
    limit: int = DEFAULT_PAGE_SIZE,
    offset: int = 0,
) -> tuple[list[Job], int]:
    _validate_pagination(limit, offset)

    statement = (
        select(Job)
        .where(Job.status == "dead_letter")
        .order_by(Job.updated_at.desc(), Job.id.desc())
        .limit(limit)
        .offset(offset)
    )

    jobs = list(db.scalars(statement).all())

    total = (
        db.scalar(
            select(func.count())
            .select_from(Job)
            .where(Job.status == "dead_letter")
        )
        or 0
    )

    return jobs, total


def get_job_metrics(db: Session) -> dict:
    """Calculate job and attempt metrics from one database statement."""

    now = datetime.now(UTC)

    job_metrics = (
        select(
            literal("job").label("kind"),
            Job.status.label("status"),
            func.count(Job.id).label("count"),
            func.count(Job.id)
            .filter(
                Job.status == "pending",
                Job.run_at <= now,
            )
            .label("ready_pending"),
            func.count(Job.id)
            .filter(
                Job.status == "retrying",
                Job.run_at <= now,
            )
            .label("ready_retrying"),
        )
        .group_by(Job.status)
    )

    attempt_metrics = (
        select(
            literal("attempt").label("kind"),
            JobAttempt.status.label("status"),
            func.count(JobAttempt.id).label("count"),
            literal(0).label("ready_pending"),
            literal(0).label("ready_retrying"),
        )
        .group_by(JobAttempt.status)
    )

    combined_metrics = union_all(
        job_metrics,
        attempt_metrics,
    ).subquery()

    rows = db.execute(
        select(
            combined_metrics.c.kind,
            combined_metrics.c.status,
            combined_metrics.c.count,
            combined_metrics.c.ready_pending,
            combined_metrics.c.ready_retrying,
        )
    ).all()

    jobs_by_status: dict[str, int] = {}
    attempts_by_status: dict[str, int] = {}

    ready_pending = 0
    ready_retrying = 0

    for kind, status, count, pending_count, retrying_count in rows:
        if kind == "job":
            jobs_by_status[status] = count
            ready_pending += pending_count
            ready_retrying += retrying_count
        else:
            attempts_by_status[status] = count

    return {
        "total_jobs": sum(jobs_by_status.values()),
        "jobs_by_status": jobs_by_status,
        "pending_queue_depth": ready_pending,
        "retrying_queue_depth": ready_retrying,
        "running_jobs": jobs_by_status.get("running", 0),
        "completed_jobs": jobs_by_status.get("completed", 0),
        "dead_letter_jobs": jobs_by_status.get("dead_letter", 0),
        "cancelled_jobs": jobs_by_status.get("cancelled", 0),
        "total_attempts": sum(attempts_by_status.values()),
        "successful_attempts": attempts_by_status.get("completed", 0),
        "failed_attempts": attempts_by_status.get("failed", 0),
    }
