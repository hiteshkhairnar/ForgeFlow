
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.schemas.errors import HTTPErrorResponse
from app.schemas.job import JobListResponse
from app.schemas.queue import (
    QueueControlResponse,
    QueueListResponse,
    QueueSummary,
)
from app.services.job_query_service import search_jobs
from app.services.queue_service import (
    get_queue_summary,
    list_queue_summaries,
    set_queue_paused,
)

router = APIRouter(prefix="/queues", tags=["Queues"])

VALID_JOB_STATUSES = {
    "pending",
    "running",
    "retrying",
    "completed",
    "dead_letter",
    "cancelled",
}


def validate_job_status(status_filter: str | None) -> str | None:
    """Normalize and validate an optional job status filter."""
    if status_filter is None:
        return None

    normalized = status_filter.strip().lower()

    if normalized not in VALID_JOB_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={
                "message": "Invalid job status",
                "allowed_values": sorted(VALID_JOB_STATUSES),
            },
        )

    return normalized


@router.get("", response_model=QueueListResponse)
def fetch_queues(
    db: Session = Depends(get_db),
):
    items = list_queue_summaries(db)

    return {
        "items": items,
        "total": len(items),
    }


@router.get(
    "/{queue_name}",
    response_model=QueueSummary,
    responses={
        404: {
            "model": HTTPErrorResponse,
            "description": "Queue not found",
        },
    },
)
def fetch_queue(
    queue_name: str,
    db: Session = Depends(get_db),
):
    queue = get_queue_summary(db, queue_name)

    if queue is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Queue not found",
        )

    return queue


@router.get(
    "/{queue_name}/jobs",
    response_model=JobListResponse,
    responses={
        404: {
            "model": HTTPErrorResponse,
            "description": "Queue not found",
        },
    },
)
def fetch_queue_jobs(
    queue_name: str,
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    status_filter: str | None = Query(
        default=None,
        alias="status",
        min_length=1,
    ),
    db: Session = Depends(get_db),
):
    queue = get_queue_summary(db, queue_name)

    if queue is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Queue not found",
        )

    normalized_status = validate_job_status(status_filter)

    items, total = search_jobs(
        db=db,
        limit=limit,
        offset=offset,
        queue_name=queue_name,
        status=normalized_status,
    )

    return {
        "items": items,
        "total": total,
        "limit": limit,
        "offset": offset,
    }


@router.post(
    "/{queue_name}/pause",
    response_model=QueueControlResponse,
)
def pause_queue(
    queue_name: str,
    db: Session = Depends(get_db),
):
    set_queue_paused(db, queue_name, True)

    return {
        "queue_name": queue_name,
        "is_paused": True,
        "message": "Queue paused. Existing running jobs will continue.",
    }


@router.post(
    "/{queue_name}/resume",
    response_model=QueueControlResponse,
)
def resume_queue(
    queue_name: str,
    db: Session = Depends(get_db),
):
    set_queue_paused(db, queue_name, False)

    return {
        "queue_name": queue_name,
        "is_paused": False,
        "message": "Queue resumed. Workers can claim eligible jobs.",
    }
