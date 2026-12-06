from datetime import datetime

from pydantic import BaseModel, Field, HttpUrl


class ProjectCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    repoUrl: HttpUrl
    internalPort: int = Field(default=3000, ge=1, le=65535)


class ProjectData(BaseModel):
    id: str
    project_id: str
    name: str
    repo_url: str
    port: int
    status: str


class ProjectSchema(BaseModel):
    id: str
    name: str
    repoUrl: str
    internalPort: int
    subdomain: str | None = None
    createdAt: datetime
    deploymentId: str | None = None
    status: str | None = None
    hostPort: int | None = None


class ProjectDeps(BaseModel):
    id: str
    projectId: str | None = None
    status: str | None = None
    containerName: str | None = None
    hostPort: int | None = None
    createdAt: datetime
    updatedAt: datetime | None = None


class ProjectCreateResponse(BaseModel):
    success: bool
    message: str
    data: ProjectData | None = None
