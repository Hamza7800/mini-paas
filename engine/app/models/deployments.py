import uuid
from datetime import datetime, timezone
from enum import Enum
from sqlalchemy import String, Integer, DateTime, ForeignKey, Text, Enum as SAEnum
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.db.session import Base
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from app.models.project import Project


class DeploymentStatus(str, Enum):
    QUEUED = "queued"
    CLONING = "cloning"
    RUNNING = "running"
    BUILDING = "building"
    DEPLOYING = "deploying"
    ACTIVE = "active"
    FAILED = "failed"
    CRASHED = "crashed"
    CANCELED = "canceled"
    EXITED = "exited"
    STOPPED = "stopped"


class Deployment(Base):
    __tablename__ = "deployments"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        "project_id",
        UUID(as_uuid=True),
        ForeignKey("projects.id", ondelete="CASCADE"),
        nullable=True,
    )
    status: Mapped[DeploymentStatus | None] = mapped_column(
        "deployment_status",
        SAEnum(
            DeploymentStatus,
            name="deployment_status",
            create_type=False,  # Drizzle already created this Postgres enum
            values_callable=lambda obj: [e.value for e in obj],
        ),
        default=DeploymentStatus.QUEUED,
        nullable=True,
    )
    image_tag: Mapped[str | None] = mapped_column("image_tag", String, nullable=True)
    image_digest: Mapped[str | None] = mapped_column("image_digest", String, nullable=True)
    git_commit: Mapped[str | None] = mapped_column("git_commit", String, nullable=True)
    container_name: Mapped[str | None] = mapped_column(
        "container_name",
        String,
        nullable=True,
    )
    container_id: Mapped[str | None] = mapped_column(
        "container_id",
        String,
        nullable=True,
    )
    host_port: Mapped[int | None] = mapped_column(
        "host_port",
        Integer,
        nullable=True,
    )
    build_logs: Mapped[str | None] = mapped_column(
        "build_logs",
        Text,
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        "created_at",
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )
    updated_at: Mapped[datetime | None] = mapped_column(
        "updated_at",
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        nullable=True,
    )

    project: Mapped["Project | None"] = relationship(back_populates="deployments")
