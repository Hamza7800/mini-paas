from pydantic import BaseModel, Field


class DeployRequest(BaseModel):
    repo_url: str
    port: int | None


class DeployResponse(BaseModel):
    container_name: str
    image_tag: str
    host_port: str
    url: str
