from collections import deque
from collections.abc import Callable
from datetime import datetime, timezone
import json
import logging
import os
from pathlib import Path
import re
import subprocess
import time
import uuid

import docker
from docker.errors import APIError, NotFound
from fastapi import HTTPException, status
import redis
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.clients.docker_engine import (
    build_project_subdomain,
    cleanup_deployment_resources,
    connect_traefik_to_network,
    normalize_port,
    retire_old_deployments,
    write_traefik_route,
)
from app.core.config import settings
from app.core.redis_keys import build_queue_key
from app.db.session import SessionLocal
from app.models.deployments import Deployment, DeploymentStatus
from app.models.project import Project
from app.schemas.project import ProjectCreateRequest
from app.services.events import publish_deployment_status

logger = logging.getLogger(__name__)

LIVE_STATUSES = {DeploymentStatus.RUNNING, DeploymentStatus.ACTIVE}


def _clean_subdomain(subdomain: str | None) -> str | None:
    if not subdomain:
        return None
    return subdomain.removesuffix(":80")


def _resolve_active_deployment(
    proj: Project, deployments: list[Deployment]
) -> Deployment | None:
    if proj.active_deployment_id:
        for dep in deployments:
            if str(dep.id) == proj.active_deployment_id and dep.status in LIVE_STATUSES:
                return dep
    for dep in sorted(deployments, key=lambda d: d.created_at, reverse=True):
        if dep.status in LIVE_STATUSES:
            return dep
    return None


def _require_owned_project(
    project_id: uuid.UUID, user_id: str, db: Session
) -> Project:
    project = db.get(Project, project_id)
    if not project:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Project not found",
        )
    if project.user_id != user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to access this project",
        )
    return project


def add_to_queue(
    project_id: str,
    dep_id: str,
    repo_url: str,
    port: int | str | None,
    user_id: str,
    dep_status: str,
    r: redis.Redis,
) -> None:
    normalized_port = normalize_port(port)
    dep_payload = {
        "id": str(dep_id),
        "project_id": str(project_id),
        "user_id": str(user_id),
        "repo_url": repo_url,
        "port": normalized_port,
        "status": dep_status,
    }
    r.lpush(build_queue_key(), json.dumps(dep_payload))
    publish_deployment_status(
        r,
        str(dep_id),
        DeploymentStatus.QUEUED,
        message="Deployment queued for worker...",
    )


def create_deployment(
    project_id: uuid.UUID,
    user_id: str,
    db: Session,
    r: redis.Redis,
    repo_url_override: str | None = None,
) -> dict[str, str]:
    project = _require_owned_project(project_id, user_id, db)
    normalized_port = normalize_port(project.internal_port)
    target_repo_url = (repo_url_override or "").strip() or project.repo_url

    new_deployment = Deployment(
        project_id=project.id,
        status=DeploymentStatus.QUEUED,
        host_port=normalized_port,
    )
    db.add(new_deployment)
    db.commit()
    db.refresh(new_deployment)

    add_to_queue(
        project_id=str(project.id),
        dep_id=str(new_deployment.id),
        repo_url=target_repo_url,
        port=normalized_port,
        user_id=project.user_id,
        dep_status=DeploymentStatus.QUEUED.value,
        r=r,
    )

    return {
        "id": str(new_deployment.id),
        "status": DeploymentStatus.QUEUED.value,
    }


def create_project_and_deploy(
    payload: ProjectCreateRequest,
    user_id: str,
    db: Session,
    r: redis.Redis,
) -> dict[str, str | int]:
    normalized_port = normalize_port(payload.internalPort)
    new_project = Project(
        user_id=user_id,
        name=payload.name,
        repo_url=str(payload.repoUrl),
        internal_port=normalized_port,
    )
    db.add(new_project)
    db.flush()

    deployment = create_deployment(
        project_id=new_project.id,
        user_id=user_id,
        db=db,
        r=r,
    )

    return {
        "id": str(deployment["id"]),
        "project_id": str(new_project.id),
        "name": new_project.name,
        "repo_url": new_project.repo_url,
        "port": normalized_port,
        "status": str(deployment["status"]),
    }


def _serialize_project_summary(proj: Project) -> dict:
    deployments = list(proj.deployments or [])
    latest_dep = max(deployments, key=lambda d: d.created_at) if deployments else None
    active_dep = _resolve_active_deployment(proj, deployments)

    active_status = active_dep.status.value if active_dep and active_dep.status else None
    latest_status = latest_dep.status.value if latest_dep and latest_dep.status else None
    primary_status = active_status or latest_status
    subdomain = _clean_subdomain(proj.subdomain)
    if active_dep and not subdomain:
        subdomain = build_project_subdomain(str(proj.id))

    return {
        "id": str(proj.id),
        "name": proj.name,
        "repoUrl": proj.repo_url,
        "internalPort": normalize_port(proj.internal_port),
        "subdomain": subdomain,
        "createdAt": proj.created_at,
        "activeDeploymentId": str(active_dep.id) if active_dep else None,
        "activeStatus": active_status,
        "deploymentId": str(latest_dep.id) if latest_dep else None,
        "latestDeploymentId": str(latest_dep.id) if latest_dep else None,
        "latestStatus": latest_status,
        "status": primary_status,
        "hostPort": (
            active_dep.host_port
            if active_dep and active_dep.host_port
            else (latest_dep.host_port if latest_dep else None)
        ),
    }


def list_projects(user_id: str, db: Session) -> list[dict]:
    stmt = (
        select(Project)
        .where(Project.user_id == user_id)
        .options(selectinload(Project.deployments))
        .order_by(Project.created_at.desc())
    )
    user_projects = db.scalars(stmt).all()
    return [_serialize_project_summary(proj) for proj in user_projects]


def get_project_detail(
    project_id: uuid.UUID, user_id: str, db: Session
) -> dict:
    stmt = (
        select(Project)
        .where(Project.id == project_id)
        .options(selectinload(Project.deployments))
    )
    project = db.scalar(stmt)
    if not project:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Project not found",
        )
    if project.user_id != user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to access this project",
        )
    return _serialize_project_summary(project)


def list_project_deployments(
    project_id: uuid.UUID, user_id: str, db: Session
) -> list[dict]:
    project = _require_owned_project(project_id, user_id, db)
    dep_stmt = (
        select(Deployment)
        .where(Deployment.project_id == project.id)
        .order_by(Deployment.created_at.desc())
    )
    deployments_list = list(db.scalars(dep_stmt).all())
    active_dep = _resolve_active_deployment(project, deployments_list)
    active_id = str(active_dep.id) if active_dep else None

    return [
        {
            "id": str(dep.id),
            "projectId": str(dep.project_id),
            "status": dep.status.value if dep.status else None,
            "imageTag": dep.image_tag,
            "containerName": dep.container_name,
            "containerId": dep.container_id,
            "hostPort": dep.host_port,
            "isActive": bool(active_id and str(dep.id) == active_id),
            "createdAt": dep.created_at,
            "updatedAt": dep.updated_at,
        }
        for dep in deployments_list
    ]


def update_deployment(
    deployment_id: uuid.UUID | str,
    status: DeploymentStatus,
    user_id: str | None = None,
    container_name: str | None = None,
    container_id: str | None = None,
    image_tag: str | None = None,
    host_port: int | str | None = None,
) -> Deployment | None:
    dep_uuid = (
        deployment_id
        if isinstance(deployment_id, uuid.UUID)
        else uuid.UUID(str(deployment_id))
    )

    with SessionLocal() as db:
        stmt = select(Deployment).where(Deployment.id == dep_uuid)
        if user_id is not None:
            stmt = stmt.join(Project).where(Project.user_id == user_id)

        deployment = db.scalar(stmt)
        if not deployment:
            return None

        deployment.status = status
        deployment.updated_at = datetime.now(timezone.utc)

        if container_name is not None:
            deployment.container_name = container_name
        if container_id is not None:
            deployment.container_id = container_id
        if image_tag is not None:
            deployment.image_tag = image_tag
        if host_port is not None:
            deployment.host_port = normalize_port(host_port)

        db.commit()
        db.refresh(deployment)
        return deployment


def resolve_project_owner_and_port(project_id: str) -> tuple[str | None, int]:
    proj_uuid = uuid.UUID(str(project_id))
    with SessionLocal() as db:
        project = db.get(Project, proj_uuid)
        if not project:
            return None, 3000
        return project.user_id, normalize_port(project.internal_port)


def sanitize_docker_name(name: str) -> str:
    cleaned = name.strip().lower()
    cleaned = re.sub(r"[^a-z0-9._-]+", "-", cleaned)
    return cleaned.strip(".-") or "app"


def build_health_check(port: int | str | None) -> dict:
    normalized_port = normalize_port(port)
    cmd = (
        f"nc -z 127.0.0.1 {normalized_port} || "
        f"nc -z localhost {normalized_port} || "
        f"wget -q --spider http://127.0.0.1:{normalized_port} || "
        f"curl -sf http://127.0.0.1:{normalized_port} >/dev/null || "
        f"node -e \"const net=require('net');const s=net.connect({normalized_port},'127.0.0.1',()=>{{s.end();process.exit(0)}});s.on('error',()=>process.exit(1));\" || "
        f"exit 1"
    )
    return {
        "test": ["CMD-SHELL", cmd],
        "interval": 5_000_000_000,      # Probe every 5s (passes immediately on first success)
        "timeout": 10_000_000_000,      # 10s per probe for slow VirtualBox/gVisor load
        "retries": 120,                 # 120 * 5s = 10m of retries after start_period
        "start_period": 300_000_000_000,  # 5m grace period (15m total health budget)
    }


def build_and_run(
    build_dir: Path,
    repo_name: str,
    deployment_id: str,
    project_id: str,
    docker_client: docker.DockerClient,
    port: int | str | None,
    user_id: str | None = None,
    on_log: Callable[[str], None] | None = None,
) -> dict[str, str | int]:
    db_owner_id, db_port = resolve_project_owner_and_port(project_id)
    resolved_user_id = user_id or db_owner_id or ""
    normalized_port = normalize_port(port if port is not None else db_port)

    deployment_short_id = deployment_id.replace("-", "")[:12]
    cleaned_name = sanitize_docker_name(repo_name)
    image_tag = f"minipaas-img-{cleaned_name}:{deployment_short_id}"
    container_name = f"minipaas-app-{cleaned_name}-{deployment_short_id}"
    network_name = f"minipaas-deploy-{deployment_short_id}"

    cmd = [
        "docker",
        "buildx",
        "build",
        "--load",
        "--progress=plain",
        "--no-cache",
        "--memory=2g",
        "--cpu-shares=512",
        "-t",
        image_tag,
        ".",
    ]

    recent_logs: deque[str] = deque(maxlen=30)
    with subprocess.Popen(
        cmd,
        cwd=str(build_dir),
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
        env={**os.environ, "DOCKER_BUILDKIT": "1"},
    ) as process:
        assert process.stdout is not None
        for line in process.stdout:
            recent_logs.append(line)
            if on_log:
                on_log(line)
            else:
                print(line, end="")
        return_code = process.wait(timeout=settings.BUILD_TIMEOUT_SECONDS)
        if return_code != 0:
            error_tail = "".join(recent_logs)
            raise RuntimeError(f"Docker build failed (exit {return_code}):\n{error_tail}")

    labels = {
        "io.minipaas.project_id": str(project_id),
        "io.minipaas.deployment_id": str(deployment_id),
    }
    if resolved_user_id:
        labels["io.minipaas.user_id"] = str(resolved_user_id)

    container = None
    try:
        try:
            docker_client.networks.get(network_name)
        except NotFound:
            docker_client.networks.create(
                name=network_name,
                driver="bridge",
                labels=labels,
            )

        try:
            existing = docker_client.containers.get(container_name)
            existing.remove(force=True)
        except NotFound:
            pass

        container = docker_client.containers.run(
            image_tag,
            name=container_name,
            detach=True,
            runtime="runsc",
            network=network_name,
            # Resource limits
            mem_limit="512m",
            memswap_limit="512m",
            nano_cpus=500_000_000,
            pids_limit=100,
            # Security hardening
            cap_drop=["ALL"],
            security_opt=["no-new-privileges:true"],
            privileged=False,
            labels=labels,
            healthcheck=build_health_check(normalized_port),
        )

        # Boot health check (~2s) BEFORE touching Traefik or retiring previous live container
        time.sleep(2)
        container.reload()
        if container.status != "running":
            boot_logs = container.logs(tail=40).decode("utf-8", errors="replace")
            raise RuntimeError(
                f"Container exited immediately during boot (status={container.status}):\n{boot_logs}"
            )
    except Exception:
        cleanup_deployment_resources(
            docker_client=docker_client,
            container_id_or_name=container.id if container is not None else container_name,
            deployment_id=deployment_id,
            project_id=project_id,
            remove_route=False,
        )
        raise

    return {
        "container_name": str(container_name),
        "image_tag": str(image_tag),
        "host_port": normalized_port,
        "container_id": str(container.id),
        "container_short_id": str(container.short_id),
        "network_name": network_name,
        "status": str(container.status),
        "url": f"http://{container_name}:{normalized_port}",
    }


def wait_for_container_health(
    docker_client: docker.DockerClient,
    container_id: str,
    max_wait: int | None = None,
) -> bool:
    timeout_seconds = max_wait if max_wait is not None else settings.CONTAINER_BOOT_TIMEOUT_SECONDS
    try:
        container = docker_client.containers.get(container_id)
        container.reload()
    except NotFound as err:
        raise RuntimeError(f"Container {container_id} disappeared during boot.") from err

    if not container.name.startswith("minipaas-app-"):
        raise RuntimeError("Invalid container: not a managed minipaas-app container.")

    deadline = time.time() + timeout_seconds
    started_at = time.time()

    while time.time() < deadline:
        container.reload()
        c_status = container.status
        state = container.attrs.get("State", {})
        health_block = state.get("Health")
        health_status = health_block.get("Status") if isinstance(health_block, dict) else None

        if c_status in ("exited", "dead", "removing"):
            logs = container.logs(tail=40).decode("utf-8", errors="replace")
            raise RuntimeError(f"Container crashed during boot (status={c_status}):\n{logs}")

        if health_status == "healthy":
            return True

        # Fallback if a custom Dockerfile explicitly disabled HEALTHCHECK (HEALTHCHECK NONE)
        if health_block is None and c_status == "running" and (time.time() - started_at) >= 4:
            return True

        if health_status == "unhealthy":
            health_logs = health_block.get("Log", []) if isinstance(health_block, dict) else []
            last_probe = health_logs[-1].get("Output", "").strip() if health_logs else "No probe output"
            app_logs = container.logs(tail=30).decode("utf-8", errors="replace")
            raise RuntimeError(
                f"Container failed health checks ({last_probe}). Recent container logs:\n{app_logs}"
            )

        time.sleep(3)

    logs = container.logs(tail=40).decode("utf-8", errors="replace")
    raise TimeoutError(
        f"Container did not become healthy within {timeout_seconds} seconds.\nRecent logs:\n{logs}"
    )


def promote_deployment_and_cutover(
    docker_client: docker.DockerClient,
    redis_client: redis.Redis,
    project_id: str,
    deployment_id: str,
    container_id: str,
    container_name: str,
    port: int | str | None,
    image_tag: str | None = None,
) -> None:
    """
    Zero-downtime cutover sequence:
      1. Connect minipaas-traefik to new container's isolated network
      2. Atomically write Traefik dynamic YAML route
      3. Flip Postgres state (prior running -> stopped, new -> running, project.active_deployment_id & subdomain)
      4. Publish SSE events
      5. Drain briefly and disconnect/stop prior containers
    """
    normalized_port = normalize_port(port)
    deployment_short_id = deployment_id.replace("-", "")[:12]
    network_name = f"minipaas-deploy-{deployment_short_id}"

    # 1. Attach Traefik to new deployment network
    connect_traefik_to_network(docker_client, network_name)

    # 2. Atomically swap Traefik route YAML
    write_traefik_route(
        project_id=str(project_id),
        container_name=container_name,
        port=normalized_port,
    )

    # 3. Atomically update Postgres state
    proj_uuid = uuid.UUID(str(project_id))
    dep_uuid = uuid.UUID(str(deployment_id))
    normalized_subdomain = build_project_subdomain(str(proj_uuid))
    now = datetime.now(timezone.utc)
    superseded_ids: list[str] = []

    with SessionLocal() as db:
        prev_running = db.scalars(
            select(Deployment).where(
                Deployment.project_id == proj_uuid,
                Deployment.id != dep_uuid,
                Deployment.status.in_([DeploymentStatus.RUNNING, DeploymentStatus.ACTIVE]),
            )
        ).all()
        for old_dep in prev_running:
            old_dep.status = DeploymentStatus.STOPPED
            old_dep.updated_at = now
            superseded_ids.append(str(old_dep.id))

        current_dep = db.get(Deployment, dep_uuid)
        if current_dep:
            current_dep.status = DeploymentStatus.RUNNING
            current_dep.container_id = container_id
            current_dep.container_name = container_name
            current_dep.host_port = normalized_port
            if image_tag:
                current_dep.image_tag = image_tag
            current_dep.updated_at = now

        project = db.get(Project, proj_uuid)
        if project:
            project.active_deployment_id = str(dep_uuid)
            project.subdomain = normalized_subdomain
            project.updated_at = now

        db.commit()

    # 4. Publish SSE updates for new live deployment and retired deployment(s)
    publish_deployment_status(
        redis_client,
        str(deployment_id),
        DeploymentStatus.RUNNING,
        message=f"Live and serving traffic at http://{normalized_subdomain}",
    )
    for old_id in superseded_ids:
        publish_deployment_status(
            redis_client,
            old_id,
            DeploymentStatus.STOPPED,
            message=f"Superseded by deployment {str(deployment_id)[:8]}",
        )

    # 5. Allow Traefik file watcher & in-flight requests to settle, then retire old container(s)
    time.sleep(2)
    retire_old_deployments(
        docker_client=docker_client,
        project_id=str(project_id),
        active_container_id=container_id,
    )

    try:
        docker_client.images.prune(filters={"dangling": True})
        docker_client.api.prune_builds(filters={"until": "24h"})
    except APIError as err:
        logger.debug("Non-fatal image/build prune error: %s", err)
