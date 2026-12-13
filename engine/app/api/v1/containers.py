import docker
from docker import errors
from docker.models.containers import Container
from fastapi import APIRouter, HTTPException, Depends, status

from app.api.deps import get_docker

router = APIRouter()


@router.get("/")
def get_containers(docker_client: docker.DockerClient = Depends(get_docker)):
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


# def get_container(container_id: str, ):
#     container = docker_client.containers.get(container_id)
#     if not container.name.startswith("minipaas-app-"):
#         raise errors.NotFound("Not a managed mini-paas container")
#     return container


# TODO: NEED TO UPDATE STATUS ON CONTAINER UPDATES SUCH AS STOP DELETE AND RESTART
def get_managed_container(
    container_id: str, docker_client: docker.DockerClient = Depends(get_docker)
) -> Container:
    try:
        container = docker_client.containers.get(container_id)
        if not container.name.startswith("minipaas-app-"):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Not a managed mini-paas container",
            )
        return container
    except errors.NotFound as nf:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(nf))
    except errors.APIError as ae:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(ae))


def format_container(container: Container, override_status: str | None = None) -> dict:
    return {
        "id": container.short_id,
        "name": container.name,
        "image": container.image.tags if container.image else [],
        "ports": container.ports,
        "status": override_status or container.status,
    }


@router.get("/{container_id}")
def get_container_by_id(container: Container = Depends(get_managed_container)):
    return format_container(container)


@router.post("/{container_id}/stop")
def stop_container(container: Container = Depends(get_managed_container)):
    try:
        container.stop()
        container.reload()
        return format_container(container)
    except errors.APIError as ae:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=str(ae)
        )


@router.post("/{container_id}/start")
def start_container(container: Container = Depends(get_managed_container)):
    try:
        # container = get_container(container_id)
        container.start()
        container.reload()
        return format_container(container)
    except errors.APIError as ae:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(ae),
        )


@router.post("/{container_id}/restart")
def restart_container(container: Container = Depends(get_managed_container)):
    try:
        # container = get_container(container_id)
        container.restart()
        container.reload()
        return format_container(container)
    except errors.APIError as ae:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=str(ae)
        )


@router.delete("/{container_id}")
def delete_container(
    remove_image: bool = True,
    docker_client: docker.DockerClient = Depends(get_docker),
    container: Container = Depends(get_managed_container),
):
    try:
        # container = get_container(container_id)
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
    except errors.APIError as ae:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=str(ae)
        )


@router.get("/{container_id}/logs")
def get_container_logs(
    tail: int = 100, container: Container = Depends(get_managed_container)
):
    try:
        # container = get_container(container_id)
        logs = container.logs(tail=tail).decode("utf-8", errors="replace")
        return {"id": container.short_id, "logs": logs, "status": container.status}
    except errors.APIError as ae:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=str(ae)
        )
