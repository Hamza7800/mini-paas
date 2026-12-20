from datetime import datetime
import re

from pydantic import BaseModel, Field, field_validator

_ENV_KEY_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")
_RESERVED_KEYS = {"HOSTNAME"}


def validate_env_key(raw_key: str) -> str:
    cleaned = raw_key.strip()
    if not cleaned:
        raise ValueError("Variable name cannot be empty")
    if len(cleaned) > 128:
        raise ValueError("Variable name must be 128 characters or fewer")
    if not _ENV_KEY_RE.match(cleaned):
        raise ValueError(
            "Variable name must start with a letter or underscore and contain only letters, digits, and underscores"
        )
    if cleaned.upper() in _RESERVED_KEYS:
        raise ValueError(f"'{cleaned}' is reserved by the container runtime")
    return cleaned


class EnvVarInput(BaseModel):
    key: str
    value: str = Field(max_length=16384)
    isSecret: bool = True

    @field_validator("key")
    @classmethod
    def check_key(cls, v: str) -> str:
        return validate_env_key(v)


class EnvVarBulkUpsertRequest(BaseModel):
    items: list[EnvVarInput] = Field(min_length=1, max_length=100)


class EnvVarUpdateRequest(BaseModel):
    key: str | None = None
    value: str | None = Field(default=None, max_length=16384)
    isSecret: bool | None = None

    @field_validator("key")
    @classmethod
    def check_optional_key(cls, v: str | None) -> str | None:
        if v is None:
            return None
        return validate_env_key(v)


class EnvVarItem(BaseModel):
    id: str
    projectId: str
    key: str
    maskedValue: str
    isSecret: bool
    createdAt: datetime
    updatedAt: datetime | None = None


class EnvVarListData(BaseModel):
    items: list[EnvVarItem]
    needsRedeploy: bool
    hasDeployments: bool


class EnvVarMutationData(BaseModel):
    items: list[EnvVarItem]
    needsRedeploy: bool
    hasDeployments: bool


class EnvVarDeleteData(BaseModel):
    id: str
    needsRedeploy: bool
    hasDeployments: bool


class EnvVarRevealData(BaseModel):
    id: str
    key: str
    value: str
