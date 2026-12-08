
from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.schemas.errors import HTTPErrorResponse
from app.schemas.job import (
    JobAttemptResponse,
    JobCreate,
    JobListResponse,
    JobMetricsResponse,
    JobResponse,
)
from app.services.job_query_service import search_jobs
from app.services.job_service import (
    DuplicateIdempotencyKeyError,
    InvalidJobStateError,
    JobNotFoundError,
    cancel_job,
    create_job,
    get_job,
    get_job_metrics,
    list_dead_letter_jobs,
    list_job_attempts,
    manually_retry_job,
)

router = APIRouter(prefix="/jobs", tags=["Jobs"])

VALID_JOB_STATUSES = {
    "pending",
    "running",
    "retrying",
    "completed",
    "dead_letter",
    "cancelled",
}


def normalize_datetime(value: datetime | None) -> datetime | None:
    """Normalize query datetimes to timezone-aware UTC."""
    if value is None:
        return None

    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)

    return value.astimezone(UTC)


@router.post(
    "",
    response_model=JobResponse,
    status_code=status.HTTP_201_CREATED,
    responses={
        400: {
            "model": HTTPErrorResponse,
            "description": "Database constraint violation",
        },
        409: {
            "model": HTTPErrorResponse,
            "description": "Duplicate idempotency key",
        },
    },
)
def submit_job(
    job_data: JobCreate,
    db: Session = Depends(get_db),
):
    try:
        return create_job(db, job_data)

    except DuplicateIdempotencyKeyError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc

    except IntegrityError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Job could not be created due to a database constraint",
        ) from exc


@router.get("", response_model=JobListResponse)
def fetch_jobs(
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    search: str | None = Query(
        default=None,
        min_length=1,
        max_length=255,
    ),
    status_filter: str | None = Query(
        default=None,
        alias="status",
        min_length=1,
    ),
    queue_name: str | None = Query(
        default=None,
        min_length=1,
        max_length=100,
    ),
    priority: int | None = Query(default=None, ge=1, le=10),
    task_name: str | None = Query(
        default=None,
        min_length=1,
        max_length=150,
    ),
    created_after: datetime | None = None,
    created_before: datetime | None = None,
    db: Session = Depends(get_db),
):
    if status_filter is not None:
        status_filter = status_filter.strip().lower()

        if status_filter not in VALID_JOB_STATUSES:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail={
                    "message": "Invalid job status",
                    "allowed_values": sorted(VALID_JOB_STATUSES),
                },
            )

    after = normalize_datetime(created_after)
    before = normalize_datetime(created_before)

    if after is not None and before is not None and after > before:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="created_after must be earlier than created_before",
        )

    items, total = search_jobs(
        db=db,
        limit=limit,
        offset=offset,
        search=search,
        status=status_filter,
        queue_name=queue_name,
        priority=priority,
        task_name=task_name,
        created_after=after,
        created_before=before,
    )

    return {
        "items": items,
        "total": total,
        "limit": limit,
        "offset": offset,
    }


@router.get("/metrics", response_model=JobMetricsResponse)
def fetch_job_metrics(
    db: Session = Depends(get_db),
):
    return get_job_metrics(db)


# Static routes must remain before /{job_id}.
@router.get("/dead-letter", response_model=JobListResponse)
def get_dead_letter_jobs(
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
):
    jobs, total = list_dead_letter_jobs(
        db,
        limit=limit,
        offset=offset,
    )

    return {
        "items": jobs,
        "total": total,
        "limit": limit,
        "offset": offset,
    }


@router.post(
    "/{job_id}/cancel",
    response_model=JobResponse,
    responses={
        404: {
            "model": HTTPErrorResponse,
            "description": "Job not found",
        },
        409: {
            "model": HTTPErrorResponse,
            "description": "Invalid job state",
        },
    },
)
def cancel_job_endpoint(
    job_id: UUID,
    db: Session = Depends(get_db),
):
    try:
        return cancel_job(db, job_id)

    except JobNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc

    except InvalidJobStateError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc


@router.post(
    "/{job_id}/retry",
    response_model=JobResponse,
    responses={
        404: {
            "model": HTTPErrorResponse,
            "description": "Job not found",
        },
        409: {
            "model": HTTPErrorResponse,
            "description": "Invalid job state",
        },
    },
)
def retry_job_endpoint(
    job_id: UUID,
    db: Session = Depends(get_db),
):
    try:
        return manually_retry_job(db, job_id)

    except JobNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc

    except InvalidJobStateError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc


@router.get(
    "/{job_id}/attempts",
    response_model=list[JobAttemptResponse],
    responses={
        404: {
            "model": HTTPErrorResponse,
            "description": "Job not found",
        },
    },
)
def get_job_attempts(
    job_id: UUID,
    db: Session = Depends(get_db),
):
    try:
        return list_job_attempts(db, job_id)

    except JobNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc


@router.get(
    "/{job_id}",
    response_model=JobResponse,
    responses={
        404: {
            "model": HTTPErrorResponse,
            "description": "Job not found",
        },
    },
)
def fetch_job(
    job_id: UUID,
    db: Session = Depends(get_db),
):
    job = get_job(db, job_id)

    if job is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Job not found",
        )

    return job


