import docker
import redis
import json

from fastapi import FastAPI, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from docker import errors
from docker.models.containers import Container
from docker_engine import (
    DockerfileGenerationError,
    GitCloneError,
    InvalidRepoURLError,
    UnsupportedStackError,
)
from schema import DeployRequest

app = FastAPI()
origins = [
    "http://localhost:3000",
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

docker_client = docker.from_env()
r = redis.Redis(
    host="localhost",
    port=6379,
    decode_responses=True,
)


@app.post("/deploy", status_code=status.HTTP_202_ACCEPTED)
def deploy_app(deploy: DeployRequest):
    try:
        deployment_job: dict = {
            "id": str(deploy.id),
            "repo_url": str(deploy.repo_url),
            "port": str(deploy.port or 3000),
            "status": str(deploy.status),
        }
        deployment_job_data = json.dumps(deployment_job)
        r.hset(f"minipaas:deploy:{deployment_job['id']}", mapping=deployment_job)
        r.lpush("minipaas:build_queue", deployment_job_data)

        # r.lpush("minipaas:build_queue",deployment_job_data)
        # build_dir, stack, repo_name = docker_engine.clone_repo(deploy.repo_url)
        # docker_engine.prepare_dockerfile(build_dir, stack)
        # container = build_and_run(build_dir, repo_name, deploy.port)
        # return container
        return deployment_job_data

    except (InvalidRepoURLError, GitCloneError, UnsupportedStackError) as client_err:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(client_err),
        )
    except (
        DockerfileGenerationError,
        errors.BuildError,
        errors.APIError,
    ) as server_err:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(server_err),
        )


@app.get("/deployments/{deployment_id}")
def get_deployments_update(deployment_id: str):
    data = r.hgetall(f"minipaas:deploy:{deployment_id}")
    if not data:
        raise HTTPException(status_code=404, detail="Deployment not found")
    if data.get("container"):
        data["container"] = json.loads(data["container"])
    return data


@app.get("/containers")
def get_containers():
    containers = docker_client.containers.list(all=True, filters={"name": "minipaas-"})
    return [
        {
            "id": c.short_id,
            "name": c.name,
            "status": c.status,
            "image": c.image.tags if c.image else [],
            "ports": c.ports,
        }
        for c in containers
    ]


def get_container(container_id: str):
    container = docker_client.containers.get(container_id)
    if not container.name.startswith("minipaas-app-"):
        raise errors.NotFound("Not a managed mini-paas container")
    return container


def format_container(container: Container, override_status: str | None = None) -> dict:
    return {
        "id": container.short_id,
        "name": container.name,
        "image": container.image.tags if container.image else [],
        "ports": container.ports,
        "status": override_status or container.status,
    }


@app.get("/containers/{container_id}")
def get_container_by_id(container_id: str):
    try:
        container = get_container(container_id)
        return format_container(container)
    except errors.NotFound as nf:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(nf))
    except errors.APIError as ae:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(ae))


@app.post("/containers/{container_id}/stop")
def stop_container(container_id):
    try:
        container = get_container(container_id)
        container.stop()
        container.reload()
        return format_container(container)
    except errors.NotFound as nf:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(nf))

    except errors.APIError as ae:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=str(ae)
        )


@app.post("/containers/{container_id}/start")
def start_container(container_id):
    try:
        container = get_container(container_id)
        container.start()
        container.reload()
        return format_container(container)
    except errors.NotFound as nf:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(nf))
    except errors.APIError as ae:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(ae),
        )


@app.post("/containers/{container_id}/restart")
def restart_container(container_id: str):
    try:
        container = get_container(container_id)
        container.restart()
        container.reload()
        return format_container(container)
    except errors.NotFound as nf:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(nf))
    except errors.APIError as ae:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=str(ae)
        )


@app.delete("/containers/{container_id}")
def delete_container(container_id: str, remove_image: bool = True):
    try:
        container = get_container(container_id)
        image_id = container.image.id if container.image else None
        image_tags = container.image.tags if container.image else []
        response = {
            "id": container.short_id,
            "name": container.name,
            "image": image_tags,
            "ports": container.ports,
            "status": "deleted",
            "image_deleted": False,
        }

        container.remove(force=True)
        if remove_image and image_id:
            try:
                docker_client.images.remove(image_id, force=True)
                response["image_deleted"] = True
            except errors.APIError:
                response["image_deleted"] = False

        return response
    except errors.NotFound as nf:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(nf))
    except errors.APIError as ae:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=str(ae)
        )


@app.get("/containers/{container_id}/logs")
def get_container_logs(container_id: str, tail: int = 100):
    try:
        container = get_container(container_id)
        logs = container.logs(tail=tail).decode("utf-8", errors="replace")
        return {"id": container.short_id, "logs": logs, "status": container.status}
    except errors.NotFound as nf:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(nf))
    except errors.APIError as ae:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=str(ae)
        )


@app.get("/health")
def get_server_health():
    return {"status": "OK"}
