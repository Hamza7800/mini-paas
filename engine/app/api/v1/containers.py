import docker
from docker import errors
from docker.models.containers import Container
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db, get_docker
from app.clients.docker_engine import cleanup_deployment_resources
from app.models import Deployment, Project, User

router = APIRouter()


def _verify_container_ownership(
    container: Container,
    user_id: str,
    db: Session,
) -> None:
    labels = container.labels or {}
    label_owner = labels.get("io.minipaas.user_id")
    if label_owner:
        if label_owner != user_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to access this container",
            )
        return

    # Fallback ownership check via Postgres for legacy containers stamped before io.minipaas.user_id
    owner_project = db.scalar(
        select(Project)
        .join(Deployment, Deployment.project_id == Project.id)
        .where(
            or_(
                Deployment.container_id == container.id,
                Deployment.container_name == container.name,
            )
        )
    )
    if not owner_project or owner_project.user_id != user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to access this container",
        )


@router.get("/")
def get_containers(
    docker_client: docker.DockerClient = Depends(get_docker),
    current_user: User = Depends(get_current_user),
):
    containers = docker_client.containers.list(
        all=True,
        filters={"label": f"io.minipaas.user_id={current_user.id}"},
    )
    return [
        {
            "status": c.status,
            "project_id": (c.labels or {}).get("io.minipaas.project_id"),
            "deployment_id": (c.labels or {}).get("io.minipaas.deployment_id"),
        }
        for c in containers
        if c.name.startswith("minipaas-app-")
    ]


def get_managed_container(
    container_id: str,
    docker_client: docker.DockerClient = Depends(get_docker),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Container:
    try:
        container = docker_client.containers.get(container_id)
        if not container.name.startswith("minipaas-app-"):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Container not found",
            )
        _verify_container_ownership(container, current_user.id, db)
        return container
    except HTTPException:
        raise
    except errors.NotFound as nf:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Container not found"
        ) from nf
    except errors.APIError as ae:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Unable to inspect container"
        ) from ae


def format_container(container: Container, override_status: str | None = None) -> dict:
    return {
        "status": override_status or container.status,
        "deployment_id": (container.labels or {}).get("io.minipaas.deployment_id"),
    }


@router.get("/{container_id}")
def get_container_by_id(container: Container = Depends(get_managed_container)):
    return format_container(container)


@router.post("/{container_id}/stop")
def stop_container(container: Container = Depends(get_managed_container)):
    try:
        container.stop(timeout=5)
        container.reload()
        return format_container(container)
    except errors.APIError as ae:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to stop container",
        ) from ae


@router.post("/{container_id}/start")
def start_container(container: Container = Depends(get_managed_container)):
    try:
        container.start()
        container.reload()
        return format_container(container)
    except errors.APIError as ae:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to start container",
        ) from ae


@router.post("/{container_id}/restart")
def restart_container(container: Container = Depends(get_managed_container)):
    try:
        container.restart(timeout=5)
        container.reload()
        return format_container(container)
    except errors.APIError as ae:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to restart container",
        ) from ae


@router.delete("/{container_id}")
def delete_container(
    remove_image: bool = True,
    docker_client: docker.DockerClient = Depends(get_docker),
    container: Container = Depends(get_managed_container),
):
    labels = container.labels or {}
    cleanup_deployment_resources(
        docker_client=docker_client,
        container_id_or_name=container.id,
        deployment_id=labels.get("io.minipaas.deployment_id"),
        project_id=labels.get("io.minipaas.project_id"),
        remove_route=False,
        remove_image=remove_image,
    )
    return {"status": "deleted"}


@router.get("/{container_id}/logs")
def get_container_logs(
    tail: int = 100,
    container: Container = Depends(get_managed_container),
):
    safe_tail = max(1, min(tail, 1000))
    try:
        logs = container.logs(tail=safe_tail).decode("utf-8", errors="replace")
        return {"logs": logs, "status": container.status}
    except errors.APIError as ae:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to read container logs",
        ) from ae
