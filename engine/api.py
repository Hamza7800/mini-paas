from fastapi import FastAPI, HTTPException, status
import docker
from docker import errors
from docker.models.containers import Container

import docker_engine
from docker_engine import (
    DockerfileGenerationError,
    GitCloneError,
    InvalidRepoURLError,
    UnsupportedStackError,
)

from deployer import build_and_run
from schema import DeployRequest, DeployResponse

# import logging

app = FastAPI()
docker_client = docker.from_env()


# logger = logging.getLogger("uvicorn.error")

#
# @app.exception_handler(Exception)
# async def global_crash_handler(request, exc: Exception):
#     logger.exception(f"Unhandled error on {request.url.path}: {exc}")
#     return JSONResponse(
#         status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
#         content={"detail": "An unexpected internal error occurred."},
#     )


@app.post("/deploy", response_model=DeployResponse)
def deploy_app(deploy: DeployRequest):
    try:
        build_dir, stack, repo_name = docker_engine.clone_repo(deploy.repo_url)
        # print("Build Dir ", build_dir)
        # print("Stack ", stack)
        docker_engine.prepare_dockerfile(build_dir, stack)
        # if is_created:
        #     print("Dockerfile created and added to", build_dir)
        container = build_and_run(build_dir, repo_name, deploy.port)
        return container

    except (InvalidRepoURLError, GitCloneError, UnsupportedStackError) as client_err:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(client_err),
        )
    except (
            DockerfileGenerationError,
            errors.BuildError,
            errors.APIError
    ) as server_err:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(server_err),
        )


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
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(nf)
        )
    except errors.APIError as ae:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(ae)
        )


@app.post("/containers/{container_id}/stop")
def stop_container(container_id):
    try:
        container = get_container(container_id)
        container.stop()
        container.reload()
        return format_container(container)
    except errors.NotFound as nf:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(nf)
        )

    except errors.APIError as ae:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(ae)
        )


@app.post("/containers/{container_id}/start")
def start_container(container_id):
    try:
        container = get_container(container_id)
        container.start()
        container.reload()
        return format_container(container)
    except errors.NotFound as nf:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(nf)
        )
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
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(nf)
        )
    except errors.APIError as ae:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(ae)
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
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(nf)
        )
    except errors.APIError as ae:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(ae)
        )


@app.get("/containers/{container_id}/logs")
def get_container_logs(container_id: str, tail: int = 100):
    try:
        container = get_container(container_id)
        logs = container.logs(tail=tail).decode("utf-8", errors="replace")
        return {
            "id": container.short_id,
            "logs": logs,
            "status": container.status
        }
    except errors.NotFound as nf:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(nf)
        )
    except errors.APIError as ae:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(ae)
        )


@app.get("/health")
def get_server_health():
    return {"status": "OK"}
