
from datetime import UTC, datetime

from sqlalchemy import case, false, func, select, union
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.job import Job
from app.models.queue import Queue


def ensure_queue(db: Session, queue_name: str) -> Queue:
    """Get an existing queue or safely create it during concurrent requests."""

    queue = db.get(Queue, queue_name)

    if queue is not None:
        return queue

    try:
        with db.begin_nested():
            queue = Queue(queue_name=queue_name)
            db.add(queue)
            db.flush()

        return queue

    except IntegrityError:
        # Another transaction may have created this queue concurrently.
        queue = db.get(Queue, queue_name)

        if queue is None:
            raise

        return queue


def list_queue_summaries(db: Session) -> list[dict]:
    """Return consistent queue statistics, including queues without jobs."""

    now = datetime.now(UTC)

    ready_condition = (
        Job.status.in_(["pending", "retrying"])
        & (Job.run_at <= now)
    )

    job_stats = (
        select(
            Job.queue_name.label("queue_name"),
            func.count(Job.id).label("total_jobs"),
            func.sum(
                case((Job.status == "pending", 1), else_=0)
            ).label("pending_jobs"),
            func.sum(
                case((Job.status == "running", 1), else_=0)
            ).label("running_jobs"),
            func.sum(
                case((Job.status == "retrying", 1), else_=0)
            ).label("retrying_jobs"),
            func.sum(
                case((Job.status == "completed", 1), else_=0)
            ).label("completed_jobs"),
            func.sum(
                case((Job.status == "dead_letter", 1), else_=0)
            ).label("dead_letter_jobs"),
            func.sum(
                case((Job.status == "cancelled", 1), else_=0)
            ).label("cancelled_jobs"),
            func.sum(
                case((ready_condition, 1), else_=0)
            ).label("queue_depth"),
        )
        .group_by(Job.queue_name)
        .subquery()
    )

    # Include both persisted queues and any legacy job queue names.
    queue_names = union(
        select(Queue.queue_name.label("queue_name")),
        select(Job.queue_name.label("queue_name")),
    ).subquery()

    statement = (
        select(
            queue_names.c.queue_name,
            func.coalesce(Queue.is_paused, false()).label("is_paused"),
            func.coalesce(job_stats.c.total_jobs, 0).label("total_jobs"),
            func.coalesce(job_stats.c.pending_jobs, 0).label("pending_jobs"),
            func.coalesce(job_stats.c.running_jobs, 0).label("running_jobs"),
            func.coalesce(job_stats.c.retrying_jobs, 0).label("retrying_jobs"),
            func.coalesce(job_stats.c.completed_jobs, 0).label("completed_jobs"),
            func.coalesce(job_stats.c.dead_letter_jobs, 0).label(
                "dead_letter_jobs"
            ),
            func.coalesce(job_stats.c.cancelled_jobs, 0).label(
                "cancelled_jobs"
            ),
            func.coalesce(job_stats.c.queue_depth, 0).label("queue_depth"),
        )
        .outerjoin(
            Queue,
            Queue.queue_name == queue_names.c.queue_name,
        )
        .outerjoin(
            job_stats,
            job_stats.c.queue_name == queue_names.c.queue_name,
        )
        .order_by(queue_names.c.queue_name.asc())
    )

    rows = db.execute(statement).mappings().all()

    return [dict(row) for row in rows]


def get_queue_summary(db: Session, queue_name: str) -> dict | None:
    """Return the summary for one queue without creating it."""

    for queue in list_queue_summaries(db):
        if queue["queue_name"] == queue_name:
            return queue

    return None


def set_queue_paused(
    db: Session,
    queue_name: str,
    paused: bool,
) -> Queue:
    """Update queue pause state while synchronizing with worker claims."""

    try:
        ensure_queue(db, queue_name)

        # Exclusive lock waits for active claims holding FOR SHARE locks.
        queue = db.scalar(
            select(Queue)
            .where(Queue.queue_name == queue_name)
            .with_for_update()
        )

        if queue is None:
            raise RuntimeError(
                f"Queue {queue_name!r} could not be created or retrieved"
            )

        queue.is_paused = paused

        db.commit()
        db.refresh(queue)

        return queue

    except Exception:
        db.rollback()
        raise
