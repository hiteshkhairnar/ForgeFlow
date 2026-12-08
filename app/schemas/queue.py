from pydantic import BaseModel


class QueueSummary(BaseModel):
    queue_name: str
    total_jobs: int
    pending_jobs: int
    running_jobs: int
    retrying_jobs: int
    completed_jobs: int
    dead_letter_jobs: int
    cancelled_jobs: int
    queue_depth: int
    is_paused: bool


class QueueListResponse(BaseModel):
    items: list[QueueSummary]
    total: int


class QueueControlResponse(BaseModel):
    queue_name: str
    is_paused: bool
    message: str