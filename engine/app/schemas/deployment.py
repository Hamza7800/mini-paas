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
