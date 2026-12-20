import uuid
from datetime import datetime, timezone
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy import String, Integer, DateTime
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.db.session import Base
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from app.models.deployments import Deployment
    from app.models.env_var import EnvVar


class Project(Base):
    __tablename__ = "projects"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[str] = mapped_column("user_id", String, nullable=False)
    name: Mapped[str] = mapped_column(
        "project_name",
        String,
        nullable=False,
    )
    repo_url: Mapped[str] = mapped_column(
        "repo_url",
        String,
        nullable=False,
    )
    stack: Mapped[str] = mapped_column(
        "stack",
        String,
        nullable=False,
        default="node",
    )
    internal_port: Mapped[int] = mapped_column(
        "internal_port", Integer, nullable=False, default=3000
    )
    active_deployment_id: Mapped[str | None] = mapped_column("active_deployment_id", String, nullable=True)
    subdomain: Mapped[str | None] = mapped_column(
        "subdomain",
        String,
        nullable=True,
        unique=True,
    )
    env_updated_at: Mapped[datetime | None] = mapped_column(
        "env_updated_at",
        DateTime(timezone=True),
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

    deployments: Mapped[list["Deployment"]] = relationship(
        back_populates="project", cascade="all, delete-orphan"
    )
    env_vars: Mapped[list["EnvVar"]] = relationship(
        back_populates="project", cascade="all, delete-orphan"
    )
