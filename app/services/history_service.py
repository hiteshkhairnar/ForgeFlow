
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.job import Job
from app.models.job_attempt import JobAttempt


def list_execution_history(
    db: Session,
    limit: int = 20,
    offset: int = 0,
    status: str | None = None,
    worker_id: str | None = None,
    task_name: str | None = None,
    queue_name: str | None = None,
    started_after: datetime | None = None,
    started_before: datetime | None = None,
) -> tuple[list[dict], int]:
    """
    Return paginated execution attempts with their parent job details.
    """

    if not 1 <= limit <= 100:
        raise ValueError("limit must be between 1 and 100")

    if offset < 0:
        raise ValueError("offset cannot be negative")

    filters = []

    if status:
        filters.append(JobAttempt.status == status.strip().lower())

    if worker_id and worker_id.strip():
        filters.append(
            JobAttempt.worker_id.icontains(
                worker_id.strip(),
                autoescape=True,
            )
        )

    if task_name and task_name.strip():
        filters.append(
            Job.task_name.icontains(
                task_name.strip(),
                autoescape=True,
            )
        )

    if queue_name and queue_name.strip():
        filters.append(
            Job.queue_name.icontains(
                queue_name.strip(),
                autoescape=True,
            )
        )

    if started_after is not None:
        filters.append(
            JobAttempt.started_at >= started_after
        )

    if started_before is not None:
        filters.append(
            JobAttempt.started_at <= started_before
        )

    base_query = (
        select(JobAttempt, Job.task_name, Job.queue_name)
        .join(Job, Job.id == JobAttempt.job_id)
        .where(*filters)
    )

    count_query = (
        select(func.count())
        .select_from(JobAttempt)
        .join(Job, Job.id == JobAttempt.job_id)
        .where(*filters)
    )

    total = db.scalar(count_query) or 0

    statement = (
        base_query
        .order_by(
            JobAttempt.started_at.desc(),
            JobAttempt.id.desc(),
        )
        .limit(limit)
        .offset(offset)
    )

    rows = db.execute(statement).all()

    items = [
        {
            "id": str(attempt.id),
            "job_id": str(attempt.job_id),
            "task_name": task_name_value,
            "queue_name": queue_name_value,
            "attempt_number": attempt.attempt_number,
            "worker_id": attempt.worker_id,
            "status": attempt.status,
            "started_at": attempt.started_at,
            "finished_at": attempt.finished_at,
            "result": attempt.result,
            "error_message": attempt.error_message,
            "duration_ms": attempt.duration_ms,
        }
        for attempt, task_name_value, queue_name_value in rows
    ]

    return items, total
