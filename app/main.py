
import logging

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.api.v1.endpoints.history import router as history_router
from app.api.v1.endpoints.jobs import router as jobs_router
from app.api.v1.endpoints.queues import router as queues_router
from app.api.v1.endpoints.workers import router as workers_router
from app.core.config import get_settings
from app.db.session import engine
from app.schemas.errors import HTTPErrorResponse
from app.schemas.health import (
    DatabaseHealthResponse,
    HealthResponse,
    RootResponse,
)

logger = logging.getLogger(__name__)

settings = get_settings()

app = FastAPI(
    title=settings.app_name,
    description="Reliable job orchestration platform",
    version="0.1.0",
    debug=settings.debug,
)

allowed_origins = [
    origin.strip()
    for origin in settings.cors_allowed_origins.split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)

app.include_router(jobs_router, prefix="/api/v1")
app.include_router(workers_router, prefix="/api/v1")
app.include_router(history_router, prefix="/api/v1")
app.include_router(queues_router, prefix="/api/v1")


@app.get(
    "/",
    tags=["Root"],
    response_model=RootResponse,
)
def root():
    return {
        "application": settings.app_name,
        "message": "ForgeFlow API is running",
        "version": "0.1.0",
    }


@app.get(
    "/health",
    tags=["Health"],
    response_model=HealthResponse,
)
def health():
    return {
        "status": "healthy",
        "application": settings.app_name,
    }


@app.get(
    "/health/database",
    tags=["Health"],
    response_model=DatabaseHealthResponse,
    responses={
        503: {
            "model": HTTPErrorResponse,
            "description": "Database connection unavailable",
        }
    },
)
def database_health():
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))

        return {
            "status": "healthy",
            "database": "connected",
        }

    except SQLAlchemyError as exc:
        logger.exception(
            "Database health check failed. Exception type: %s",
            type(exc).__name__,
        )

        raise HTTPException(
            status_code=503,
            detail="Database connection unavailable",
        ) from exc
