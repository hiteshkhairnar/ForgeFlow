from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict


class ExecutionHistoryItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    job_id: UUID
    task_name: str
    queue_name: str
    attempt_number: int
    worker_id: str
    status: str
    started_at: datetime
    finished_at: datetime | None
    result: dict[str, Any] | None
    error_message: str | None
    duration_ms: int | None


class ExecutionHistoryResponse(BaseModel):
    items: list[ExecutionHistoryItem]
    total: int
    limit: int
    offset: int