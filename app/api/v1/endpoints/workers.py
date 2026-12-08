
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.schemas.errors import HTTPErrorResponse
from app.schemas.worker import (
    WorkerListResponse,
    WorkerResponse,
)
from app.services.worker_registry_service import (
    get_worker,
    get_worker_counts,
    get_worker_response_data,
    get_workers,
)

router = APIRouter(prefix="/workers", tags=["Workers"])


@router.get("", response_model=WorkerListResponse)
def fetch_workers(
    db: Session = Depends(get_db),
):
    workers = get_workers(db)
    total, online, offline = get_worker_counts(db)

    return {
        "items": [
            get_worker_response_data(worker)
            for worker in workers
        ],
        "total": total,
        "online": online,
        "offline": offline,
    }


@router.get(
    "/{worker_id}",
    response_model=WorkerResponse,
    responses={
        404: {
            "model": HTTPErrorResponse,
            "description": "Worker not found",
        },
    },
)
def fetch_worker(
    worker_id: str,
    db: Session = Depends(get_db),
):
    worker = get_worker(db, worker_id)

    if worker is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Worker not found",
        )

    return get_worker_response_data(worker)
