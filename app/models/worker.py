
from datetime import datetime

from sqlalchemy import DateTime, Index, Integer, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base


class Worker(Base):
    __tablename__ = "workers"

    __table_args__ = (
        Index(
            "ix_workers_last_heartbeat_at",
            "last_heartbeat_at",
        ),
        Index(
            "ix_workers_status_heartbeat",
            "status",
            "last_heartbeat_at",
        ),
    )

    worker_id: Mapped[str] = mapped_column(
        String(255),
        primary_key=True,
    )

    hostname: Mapped[str] = mapped_column(
        String(255),
        nullable=False,
    )

    process_id: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
    )

    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="active",
        server_default="active",
    )

    current_job_id: Mapped[str | None] = mapped_column(
        String(36),
        nullable=True,
    )

    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    last_heartbeat_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    stopped_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
