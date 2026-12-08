from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator


class JobCreate(BaseModel):
    task_name: str = Field(min_length=1, max_length=150)
    queue_name: str = Field(default="default", min_length=1, max_length=100)
    payload: dict[str, Any]
    priority: int = Field(default=5, ge=1, le=10)
    run_at: datetime | None = None
    max_attempts: int = Field(default=3, ge=1, le=20)
    idempotency_key: str | None = Field(default=None, max_length=255)

    @field_validator("task_name", "queue_name")
    @classmethod
    def strip_required_strings(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Value cannot be blank")
        return value

    @field_validator("idempotency_key")
    @classmethod
    def normalize_idempotency_key(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        return value or None

    @field_validator("run_at")
    @classmethod
    def normalize_run_at(cls, value: datetime | None) -> datetime:
        if value is None:
            return datetime.now(UTC)
        if value.tzinfo is None:
            raise ValueError("run_at must include a timezone")
        return value


class JobResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    task_name: str
    queue_name: str
    payload: dict[str, Any]
    status: str
    priority: int
    run_at: datetime
    max_attempts: int
    attempts: int
    idempotency_key: str | None
    last_error: str | None
    created_at: datetime
    updated_at: datetime
    started_at: datetime | None
    completed_at: datetime | None


class JobListResponse(BaseModel):
    items: list[JobResponse]
    total: int
    limit: int
    offset: int


class JobAttemptResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    job_id: UUID
    attempt_number: int
    worker_id: str
    status: str
    started_at: datetime
    finished_at: datetime | None
    result: dict[str, Any] | None
    error_message: str | None
    duration_ms: int | None


class JobMetricsResponse(BaseModel):
    total_jobs: int
    jobs_by_status: dict[str, int]

    pending_queue_depth: int
    retrying_queue_depth: int
    running_jobs: int

    completed_jobs: int
    dead_letter_jobs: int
    cancelled_jobs: int

    total_attempts: int
    successful_attempts: int
    failed_attempts: int
