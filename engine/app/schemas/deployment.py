from typing import Literal

from pydantic import BaseModel


class DeployRequest(BaseModel):
    id: str
    repo_url: str
    port: int
    status: str


class DeployResponse(BaseModel):
    container_name: str
    image_tag: str
    host_port: str
    url: str


class NewDeployRequest(BaseModel):
    repo_url: str | None = None


class NewDeploy(BaseModel):
    id: str
    status: str


class DeploymentActionResult(BaseModel):
    id: str
    project_id: str
    status: str
    is_active: bool


class RedeployResult(BaseModel):
    id: str
    project_id: str
    status: str


class DeploymentDeleteResult(BaseModel):
    id: str
    project_id: str
    status: str


class DeploymentLogsData(BaseModel):
    kind: Literal["build", "runtime"]
    logs: str
    status: str
    containerStatus: str | None = None
    available: bool
