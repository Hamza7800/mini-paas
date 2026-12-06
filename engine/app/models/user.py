from datetime import datetime
from sqlalchemy import String, Boolean, DateTime, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.db.session import Base


class User(Base):
    __tablename__ = "user"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    name: Mapped[str] = mapped_column(String)
    email: Mapped[str] = mapped_column(String)
    email_verified: Mapped[bool] = mapped_column("email_verified", Boolean)


class AuthSession(Base):
    __tablename__ = "session"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    token: Mapped[str] = mapped_column(String, unique=True)
    expires_at: Mapped[datetime] = mapped_column("expires_at", DateTime(timezone=True))
    user_id: Mapped[str] = mapped_column("user_id", String, ForeignKey("user.id"))

    user: Mapped["User"] = relationship()


class Jwks(Base):
    __tablename__ = "jwks"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    public_key: Mapped[str] = mapped_column("public_key", String, nullable=False)
    private_key: Mapped[str] = mapped_column("private_key", String, nullable=False)
    created_at: Mapped[datetime] = mapped_column("created_at", DateTime(timezone=True))
