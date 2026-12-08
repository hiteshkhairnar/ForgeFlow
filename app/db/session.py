
from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from app.core.config import get_settings

settings = get_settings()

engine = create_engine(
    settings.database_url,
    pool_pre_ping=True,
    connect_args={
        "connect_timeout": settings.db_connect_timeout_seconds,
    },
)


if engine.dialect.name == "postgresql":

    @event.listens_for(engine, "begin")
    def set_transaction_timeouts(connection):
        connection.exec_driver_sql(
            f"SET LOCAL statement_timeout = "
            f"'{settings.db_statement_timeout_ms}ms'"
        )
        connection.exec_driver_sql(
            f"SET LOCAL lock_timeout = "
            f"'{settings.db_lock_timeout_ms}ms'"
        )


SessionLocal = sessionmaker(
    bind=engine,
    autoflush=False,
    autocommit=False,
)


class Base(DeclarativeBase):
    pass


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
