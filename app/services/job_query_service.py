
from datetime import datetime

from sqlalchemy import String, cast, func, or_, select
from sqlalchemy.orm import Session

from app.models.job import Job


def list_search_filters(
    search: str | None = None,
    status: str | None = None,
    queue_name: str | None = None,
    priority: int | None = None,
    task_name: str | None = None,
    created_after: datetime | None = None,
    created_before: datetime | None = None,
) -> list:
    """Build reusable filters for job search and count queries."""

    filters = []

    if search and search.strip():
        term = search.strip()

        filters.append(
            or_(
                Job.task_name.icontains(term, autoescape=True),
                Job.queue_name.icontains(term, autoescape=True),
                cast(Job.id, String).icontains(
                    term,
                    autoescape=True,
                ),
            )
        )

    if status and status.strip():
        filters.append(
            Job.status == status.strip().lower()
        )

    if queue_name and queue_name.strip():
        filters.append(
            Job.queue_name == queue_name.strip()
        )

    if priority is not None:
        filters.append(Job.priority == priority)

    if task_name and task_name.strip():
        filters.append(
            Job.task_name.icontains(
                task_name.strip(),
                autoescape=True,
            )
        )

    if created_after is not None:
        filters.append(Job.created_at >= created_after)

    if created_before is not None:
        filters.append(Job.created_at <= created_before)

    return filters


def search_jobs(
    db: Session,
    limit: int = 20,
    offset: int = 0,
    search: str | None = None,
    status: str | None = None,
    queue_name: str | None = None,
    priority: int | None = None,
    task_name: str | None = None,
    created_after: datetime | None = None,
    created_before: datetime | None = None,
) -> tuple[list[Job], int]:
    """Search jobs with filtering and stable pagination."""

    if not 1 <= limit <= 100:
        raise ValueError("limit must be between 1 and 100")

    if offset < 0:
        raise ValueError("offset cannot be negative")

    filters = list_search_filters(
        search=search,
        status=status,
        queue_name=queue_name,
        priority=priority,
        task_name=task_name,
        created_after=created_after,
        created_before=created_before,
    )

    total = db.scalar(
        select(func.count(Job.id)).where(*filters)
    ) or 0

    statement = (
        select(Job)
        .where(*filters)
        .order_by(
            Job.created_at.desc(),
            Job.id.desc(),
        )
        .limit(limit)
        .offset(offset)
    )

    items = list(db.scalars(statement).all())

    return items, total
