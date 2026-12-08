
"""Create persistent worker registry."""

from alembic import op
import sqlalchemy as sa

revision = "b7c2e91a4d60"
down_revision = "3f43d91f91f2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "workers",
        sa.Column(
            "worker_id",
            sa.String(length=255),
            primary_key=True,
        ),
        sa.Column(
            "hostname",
            sa.String(length=255),
            nullable=False,
        ),
        sa.Column(
            "process_id",
            sa.Integer(),
            nullable=False,
        ),
        sa.Column(
            "status",
            sa.String(length=20),
            nullable=False,
            server_default="active",
        ),
        sa.Column(
            "current_job_id",
            sa.String(length=36),
            nullable=True,
        ),
        sa.Column(
            "started_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "last_heartbeat_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "stopped_at",
            sa.DateTime(timezone=True),
            nullable=True,
        ),
    )

    op.create_index(
        "ix_workers_last_heartbeat_at",
        "workers",
        ["last_heartbeat_at"],
    )

    op.create_index(
        "ix_workers_status_heartbeat",
        "workers",
        ["status", "last_heartbeat_at"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_workers_status_heartbeat",
        table_name="workers",
    )

    op.drop_index(
        "ix_workers_last_heartbeat_at",
        table_name="workers",
    )

    op.drop_table("workers")
