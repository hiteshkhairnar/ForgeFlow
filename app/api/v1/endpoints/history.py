
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.schemas.history import ExecutionHistoryResponse
from app.services.history_service import list_execution_history

router = APIRouter(prefix="/history", tags=["Execution History"])

VALID_ATTEMPT_STATUSES = {
    "running",
    "completed",
    "failed",
}


def normalize_datetime(value: datetime | None) -> datetime | None:
    """Normalize datetime values to timezone-aware UTC."""
    if value is None:
        return None

    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)

    return value.astimezone(UTC)


@router.get("", response_model=ExecutionHistoryResponse)
def fetch_execution_history(
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    status_filter: str | None = Query(
        default=None,
        alias="status",
        min_length=1,
    ),
    worker_id: str | None = Query(default=None, min_length=1),
    task_name: str | None = Query(default=None, min_length=1),
    queue_name: str | None = Query(default=None, min_length=1),
    started_after: datetime | None = None,
    started_before: datetime | None = None,
    db: Session = Depends(get_db),
):
    if status_filter is not None:
        status_filter = status_filter.strip().lower()

        if status_filter not in VALID_ATTEMPT_STATUSES:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail={
                    "message": "Invalid execution status",
                    "allowed_values": sorted(VALID_ATTEMPT_STATUSES),
                },
            )

    after = normalize_datetime(started_after)
    before = normalize_datetime(started_before)

    if after is not None and before is not None and after > before:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="started_after must be earlier than started_before",
        )

    items, total = list_execution_history(
        db=db,
        limit=limit,
        offset=offset,
        status=status_filter,
        worker_id=worker_id,
        task_name=task_name,
        queue_name=queue_name,
        started_after=after,
        started_before=before,
    )

    return {
        "items": items,
        "total": total,
        "limit": limit,
        "offset": offset,
    }
