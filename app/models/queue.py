
from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    String,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base


class Queue(Base):
    __tablename__ = "queues"

    __table_args__ = (
        CheckConstraint(
            "length(trim(queue_name)) > 0",
            name="ck_queues_name_not_blank",
        ),
    )

    queue_name: Mapped[str] = mapped_column(
        String(100),
        primary_key=True,
    )

    is_paused: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default="false",
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )
