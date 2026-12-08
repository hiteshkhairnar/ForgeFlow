from typing import Literal

from pydantic import BaseModel


class RootResponse(BaseModel):
    application: str
    message: str
    version: str


class HealthResponse(BaseModel):
    status: Literal["healthy"]
    application: str


class DatabaseHealthResponse(BaseModel):
    status: Literal["healthy"]
    database: Literal["connected"]