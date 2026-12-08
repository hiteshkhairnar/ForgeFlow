
from datetime import datetime

from pydantic import BaseModel, ConfigDict


class WorkerResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    worker_id: str
    hostname: str
    process_id: int
    status: str
    is_online: bool
    current_job_id: str | None
    started_at: datetime
    last_heartbeat_at: datetime
    stopped_at: datetime | None


class WorkerListResponse(BaseModel):
    items: list[WorkerResponse]
    total: int
    online: int
    offline: int
