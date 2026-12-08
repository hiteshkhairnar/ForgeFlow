
from datetime import UTC, datetime, timedelta

from sqlalchemy import case, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.worker import Worker

WORKER_HEARTBEAT_TIMEOUT_SECONDS = 45


def utc_now() -> datetime:
    return datetime.now(UTC)


def as_utc(value: datetime) -> datetime:
    """Normalize database datetimes to timezone-aware UTC."""

    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)

    return value.astimezone(UTC)



def register_worker(
    db: Session,
    worker_id: str,
    hostname: str,
    process_id: int,
) -> Worker:
    """Register a worker or refresh its existing registration."""

    if not worker_id.strip():
        raise ValueError("worker_id cannot be blank")

    if not hostname.strip():
        raise ValueError("hostname cannot be blank")

    if process_id <= 0:
        raise ValueError("process_id must be positive")

    try:
        worker = db.get(Worker, worker_id)
        now = utc_now()

        if worker is None:
            worker = Worker(
                worker_id=worker_id,
                hostname=hostname,
                process_id=process_id,
                status="active",
                current_job_id=None,
                started_at=now,
                last_heartbeat_at=now,
                stopped_at=None,
            )

            try:
                with db.begin_nested():
                    db.add(worker)
                    db.flush()

            except IntegrityError:
                worker = db.get(Worker, worker_id)

                if worker is None:
                    raise

        worker.hostname = hostname
        worker.process_id = process_id
        worker.status = "active"
        worker.current_job_id = None
        worker.started_at = now
        worker.last_heartbeat_at = now
        worker.stopped_at = None

        db.commit()
        db.refresh(worker)

        return worker

    except Exception:
        db.rollback()
        raise


def record_worker_heartbeat(
    db: Session,
    worker_id: str,
    current_job_id: str | None = None,
) -> Worker:
    """Record a heartbeat and the worker's current execution state."""

    try:
        worker = db.get(Worker, worker_id)

        if worker is None:
            raise ValueError(
                f"Worker {worker_id} is not registered"
            )

        worker.status = "active"
        worker.last_heartbeat_at = utc_now()
        worker.current_job_id = current_job_id
        worker.stopped_at = None

        db.commit()
        db.refresh(worker)

        return worker

    except Exception:
        db.rollback()
        raise


def stop_worker(
    db: Session,
    worker_id: str,
) -> None:
    """Mark a worker as stopped."""

    try:
        worker = db.get(Worker, worker_id)

        if worker is None:
            return

        now = utc_now()

        worker.status = "stopped"
        worker.current_job_id = None
        worker.stopped_at = now
        worker.last_heartbeat_at = now

        db.commit()

    except Exception:
        db.rollback()
        raise


def is_worker_online(worker: Worker) -> bool:
    """Determine whether a worker has sent a recent heartbeat."""

    if worker.status != "active":
        return False

    last_heartbeat = as_utc(worker.last_heartbeat_at)
    elapsed = utc_now() - last_heartbeat

    return (
        timedelta(0)
        <= elapsed
        <= timedelta(seconds=WORKER_HEARTBEAT_TIMEOUT_SECONDS)
    )


def list_workers(db: Session) -> list[Worker]:
    statement = select(Worker).order_by(
        Worker.last_heartbeat_at.desc(),
        Worker.worker_id.asc(),
    )

    return list(db.scalars(statement).all())


def get_worker(
    db: Session,
    worker_id: str,
) -> Worker | None:
    return db.get(Worker, worker_id)


def get_worker_counts(
    db: Session,
) -> tuple[int, int, int]:
    """Return total, online, and offline counts from one query."""

    now = utc_now()
    cutoff = now - timedelta(
        seconds=WORKER_HEARTBEAT_TIMEOUT_SECONDS
    )

    is_online = (
        (Worker.status == "active")
        & (Worker.last_heartbeat_at >= cutoff)
        & (Worker.last_heartbeat_at <= now)
    )

    statement = select(
        func.count(Worker.worker_id),
        func.coalesce(
            func.sum(case((is_online, 1), else_=0)),
            0,
        ),
    )

    total, online = db.execute(statement).one()

    total = int(total or 0)
    online = int(online or 0)
    offline = total - online

    return total, online, offline


def get_worker_response_data(worker: Worker) -> dict:
    """Build the API response representation of a worker."""

    return {
        "worker_id": worker.worker_id,
        "hostname": worker.hostname,
        "process_id": worker.process_id,
        "status": worker.status,
        "is_online": is_worker_online(worker),
        "current_job_id": worker.current_job_id,
        "started_at": worker.started_at,
        "last_heartbeat_at": worker.last_heartbeat_at,
        "stopped_at": worker.stopped_at,
    }


def get_workers(db: Session) -> list[Worker]:
    return list_workers(db)
