
"""Create persistent queue controls."""

from alembic import op
import sqlalchemy as sa

revision = "c8d3f20a5e71"
down_revision = "b7c2e91a4d60"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "queues",
        sa.Column(
            "queue_name",
            sa.String(length=100),
            primary_key=True,
        ),
        sa.Column(
            "is_paused",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.CheckConstraint(
            "length(trim(queue_name)) > 0",
            name="ck_queues_name_not_blank",
        ),
    )
    
    # Backfill queue records for jobs created before queue controls existed.
    op.execute(
        sa.text(
            """
            INSERT INTO queues (queue_name)
            SELECT DISTINCT queue_name
            FROM jobs
            WHERE queue_name IS NOT NULL
              AND length(trim(queue_name)) > 0
            ON CONFLICT (queue_name) DO NOTHING
            """
        )
    )



def downgrade() -> None:
    op.drop_table("queues")
