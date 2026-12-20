from collections import deque
from collections.abc import Callable
from datetime import datetime, timezone
import json
import logging
import os
from pathlib import Path
import re
import subprocess
import threading
import time
import uuid

import docker
from docker.errors import APIError, NotFound
from fastapi import HTTPException, status
import redis
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.clients.docker_engine import (
    GitCloneError,
    InvalidRepoURLError,
    UnsupportedStackError,
    build_project_subdomain,
    cleanup_deployment_resources,
    connect_traefik_to_network,
    normalize_port,
    normalize_stack,
    remove_traefik_route,
    retire_old_deployments,
    validate_remote_repo_for_stack,
    write_traefik_route,
)
from app.core.config import settings
from app.core.redis_keys import (
    build_queue_key,
    deployment_build_logs_key,
    deployment_events_key,
)
from app.db.session import SessionLocal
from app.models.deployments import Deployment, DeploymentStatus
from app.models.project import Project
from app.schemas.project import ProjectCreateRequest
from app.services.env_vars import get_decrypted_project_env_dict
from app.services.events import publish_deployment_status

logger = logging.getLogger(__name__)

LIVE_STATUSES = {DeploymentStatus.RUNNING, DeploymentStatus.ACTIVE}
IN_PROGRESS_STATUSES = {
    DeploymentStatus.QUEUED,
    DeploymentStatus.CLONING,
    DeploymentStatus.BUILDING,
    DeploymentStatus.DEPLOYING,
}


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
    stack: str,
    port: int | str | None,
    user_id: str,
    dep_status: str,
    r: redis.Redis,
) -> None:
    default_port = 8000 if stack == "python" else 3000
    normalized_port = normalize_port(port, default=default_port)
    dep_payload = {
        "id": str(dep_id),
        "project_id": str(project_id),
        "user_id": str(user_id),
        "repo_url": repo_url,
        "stack": stack,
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

    existing_in_progress = db.scalar(
        select(Deployment).where(
            Deployment.project_id == project.id,
            Deployment.status.in_(list(IN_PROGRESS_STATUSES)),
        )
    )
    if existing_in_progress:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A deployment is already in progress for this project.",
        )

    stack_key = normalize_stack(project.stack)
    default_port = 8000 if stack_key == "python" else 3000
    normalized_port = normalize_port(project.internal_port, default=default_port)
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
        stack=stack_key,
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
    try:
        stack_key = normalize_stack(payload.stack)
        canonical_repo_url = validate_remote_repo_for_stack(
            repo_url=str(payload.repoUrl),
            selected_stack=stack_key,
        )
    except (InvalidRepoURLError, UnsupportedStackError, GitCloneError) as err:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(err),
        ) from err

    default_port = 8000 if stack_key == "python" else 3000
    normalized_port = normalize_port(payload.internalPort, default=default_port)
    new_project = Project(
        user_id=user_id,
        name=payload.name.strip(),
        repo_url=canonical_repo_url,
        stack=stack_key,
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
        "stack": new_project.stack,
        "port": normalized_port,
        "status": str(deployment["status"]),
    }


def _serialize_project_summary(proj: Project) -> dict:
    deployments = sorted(
        list(proj.deployments or []),
        key=lambda d: d.created_at,
        reverse=True,
    )
    latest_dep = deployments[0] if deployments else None
    in_progress_dep = next(
        (d for d in deployments if d.status in IN_PROGRESS_STATUSES),
        None,
    )
    tracked_dep = in_progress_dep or latest_dep
    active_dep = _resolve_active_deployment(proj, deployments)

    active_status = active_dep.status.value if active_dep and active_dep.status else None
    tracked_status = (
        tracked_dep.status.value if tracked_dep and tracked_dep.status else None
    )
    primary_status = active_status or tracked_status
    subdomain = _clean_subdomain(proj.subdomain)
    if active_dep and not subdomain:
        subdomain = build_project_subdomain(str(proj.id))

    baseline_dep = active_dep or latest_dep
    needs_redeploy = bool(
        baseline_dep
        and proj.env_updated_at
        and proj.env_updated_at > baseline_dep.created_at
    )
    env_count = len(proj.env_vars) if proj.env_vars is not None else 0

    return {
        "id": str(proj.id),
        "name": proj.name,
        "repoUrl": proj.repo_url,
        "stack": proj.stack or "node",
        "internalPort": normalize_port(proj.internal_port),
        "subdomain": subdomain,
        "createdAt": proj.created_at,
        "activeDeploymentId": str(active_dep.id) if active_dep else None,
        "activeStatus": active_status,
        "deploymentId": str(latest_dep.id) if latest_dep else None,
        "latestDeploymentId": str(tracked_dep.id) if tracked_dep else None,
        "latestStatus": tracked_status,
        "status": primary_status,
        "needsRedeploy": needs_redeploy,
        "envCount": env_count,
        "hostPort": (
            active_dep.host_port
            if active_dep and active_dep.host_port
            else (tracked_dep.host_port if tracked_dep else None)
        ),
    }


def list_projects(user_id: str, db: Session) -> list[dict]:
    stmt = (
        select(Project)
        .where(Project.user_id == user_id)
        .options(selectinload(Project.deployments), selectinload(Project.env_vars))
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
        .options(selectinload(Project.deployments), selectinload(Project.env_vars))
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
            "hostPort": dep.host_port,
            "hasContainer": bool(dep.container_id or dep.container_name),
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


def resolve_project_owner_and_port(project_id: str) -> tuple[str | None, int, str]:
    proj_uuid = uuid.UUID(str(project_id))
    with SessionLocal() as db:
        project = db.get(Project, proj_uuid)
        if not project:
            return None, 3000, "node"
        stack_key = project.stack or "node"
        default_port = 8000 if stack_key == "python" else 3000
        return (
            project.user_id,
            normalize_port(project.internal_port, default=default_port),
            stack_key,
        )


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
        f"node -e \"const net=require('net');const s=net.connect({normalized_port},'127.0.0.1',()=>{{s.end();process.exit(0)}});s.on('error',()=>process.exit(1));\" 2>/dev/null || "
        f"python3 -c \"import socket,sys;s=socket.create_connection(('127.0.0.1',{normalized_port}),3);s.close();sys.exit(0)\" 2>/dev/null || "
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
    db_owner_id, db_port, _ = resolve_project_owner_and_port(project_id)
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

    user_env = get_decrypted_project_env_dict(str(project_id))
    container_env = {
        **user_env,
        "PORT": str(normalized_port),
        "HOST": "0.0.0.0",
    }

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
            environment=container_env,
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

        # Note: While c_status == "running" and time.time() < deadline, keep polling even if
        # Docker's probe counter temporarily marked Health.Status == "unhealthy" (e.g. slow VBox
        # boot exceeding an older container's start_period). Docker continues probing every 5s
        # and flips Status -> "healthy" as soon as the app binds its port.
        time.sleep(3)

    last_probe = ""
    state = container.attrs.get("State", {})
    health_block = state.get("Health")
    if isinstance(health_block, dict):
        health_logs = health_block.get("Log", [])
        if health_logs:
            last_probe = f" Last probe: {health_logs[-1].get('Output', '').strip()}"
    logs = container.logs(tail=40).decode("utf-8", errors="replace")
    raise TimeoutError(
        f"Container did not become healthy within {timeout_seconds} seconds.{last_probe}\nRecent logs:\n{logs}"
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
        message="Application is live and serving traffic.",
    )
    for old_id in superseded_ids:
        publish_deployment_status(
            redis_client,
            old_id,
            DeploymentStatus.STOPPED,
            message="Replaced by newer live deployment.",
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


def _require_owned_deployment(
    deployment_id: uuid.UUID, user_id: str, db: Session
) -> tuple[Deployment, Project]:
    deployment = db.get(Deployment, deployment_id)
    if not deployment or not deployment.project_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Deployment not found",
        )

    project = db.get(Project, deployment.project_id)
    if not project:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Project not found",
        )

    if project.user_id != user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to manage this deployment",
        )

    return deployment, project


def _find_managed_container(
    docker_client: docker.DockerClient,
    deployment: Deployment,
    user_id: str,
):
    candidates = [c for c in (deployment.container_id, deployment.container_name) if c]
    for ref in candidates:
        try:
            container = docker_client.containers.get(ref)
            if not container.name.startswith("minipaas-app-"):
                continue
            container_owner = (container.labels or {}).get("io.minipaas.user_id")
            if container_owner and container_owner != user_id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You do not have permission to manage this container",
                )
            return container
        except NotFound:
            continue
    return None


def _resolve_deployment_network_name(container, deployment_id: uuid.UUID) -> str:
    attached = list(
        container.attrs.get("NetworkSettings", {}).get("Networks", {}).keys()
    )
    for net_name in attached:
        if net_name.startswith("minipaas-deploy-"):
            return net_name
    short_id = str(deployment_id).replace("-", "")[:12]
    return f"minipaas-deploy-{short_id}"


def stop_deployment(
    deployment_id: uuid.UUID,
    user_id: str,
    db: Session,
    docker_client: docker.DockerClient,
    redis_client: redis.Redis,
) -> dict[str, str | bool]:
    deployment, project = _require_owned_deployment(deployment_id, user_id, db)

    if deployment.status in IN_PROGRESS_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot stop a deployment while it is building or booting.",
        )

    is_currently_active = (
        project.active_deployment_id == str(deployment.id)
        or (project.active_deployment_id is None and deployment.status in LIVE_STATUSES)
    )

    container = _find_managed_container(docker_client, deployment, user_id)

    # Unroute live traffic first before stopping container
    if is_currently_active:
        remove_traefik_route(str(project.id))

    network_names: set[str] = {
        f"minipaas-deploy-{str(deployment.id).replace('-', '')[:12]}"
    }
    if container is not None:
        container.reload()
        for net_name in (
            container.attrs.get("NetworkSettings", {}).get("Networks", {}).keys()
        ):
            if net_name.startswith("minipaas-deploy-"):
                network_names.add(net_name)

    try:
        traefik = docker_client.containers.get("minipaas-traefik")
    except NotFound:
        traefik = None

    if traefik is not None:
        for net_name in network_names:
            try:
                net = docker_client.networks.get(net_name)
                net.disconnect(traefik)
            except Exception:
                pass

    if container is not None and container.status == "running":
        try:
            container.stop(timeout=5)
        except APIError as err:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Unable to stop application container: {err.explanation or err}",
            ) from err

    now = datetime.now(timezone.utc)
    deployment.status = DeploymentStatus.STOPPED
    deployment.updated_at = now

    if is_currently_active:
        other_live = db.scalar(
            select(Deployment)
            .where(
                Deployment.project_id == project.id,
                Deployment.id != deployment.id,
                Deployment.status.in_(list(LIVE_STATUSES)),
            )
            .order_by(Deployment.created_at.desc())
        )
        project.active_deployment_id = str(other_live.id) if other_live else None
        project.updated_at = now

    db.commit()

    publish_deployment_status(
        redis_client,
        str(deployment.id),
        DeploymentStatus.STOPPED,
        message="Deployment stopped.",
    )

    return {
        "id": str(deployment.id),
        "project_id": str(project.id),
        "status": DeploymentStatus.STOPPED.value,
        "is_active": False,
    }


def _complete_container_boot_and_cutover(
    docker_client: docker.DockerClient,
    redis_client: redis.Redis,
    project_id: str,
    deployment_id: str,
    container_id: str,
    container_name: str,
    network_name: str,
    port: int,
) -> None:
    """Background monitor for Start/Restart: waits until container passes health checks before marking Live."""
    proj_uuid = uuid.UUID(str(project_id))
    dep_uuid = uuid.UUID(str(deployment_id))

    try:
        # Give Docker daemon a moment after start/restart to reset Health.Status -> "starting"
        time.sleep(2)
        wait_for_container_health(
            docker_client=docker_client,
            container_id=container_id,
            max_wait=settings.CONTAINER_BOOT_TIMEOUT_SECONDS,
        )

        with SessionLocal() as db:
            current_dep = db.get(Deployment, dep_uuid)
            if not current_dep or current_dep.status != DeploymentStatus.DEPLOYING:
                return

        connect_traefik_to_network(docker_client, network_name)
        write_traefik_route(
            project_id=str(project_id),
            container_name=container_name,
            port=port,
        )

        now = datetime.now(timezone.utc)
        normalized_subdomain = build_project_subdomain(str(project_id))
        superseded_ids: list[str] = []

        with SessionLocal() as db:
            prev_running = db.scalars(
                select(Deployment).where(
                    Deployment.project_id == proj_uuid,
                    Deployment.id != dep_uuid,
                    Deployment.status.in_(list(LIVE_STATUSES)),
                )
            ).all()
            for old_dep in prev_running:
                old_dep.status = DeploymentStatus.STOPPED
                old_dep.updated_at = now
                superseded_ids.append(str(old_dep.id))

            dep = db.get(Deployment, dep_uuid)
            if dep:
                dep.status = DeploymentStatus.RUNNING
                dep.container_id = container_id
                dep.container_name = container_name
                dep.host_port = port
                dep.updated_at = now

            proj = db.get(Project, proj_uuid)
            if proj:
                proj.active_deployment_id = str(dep_uuid)
                proj.subdomain = normalized_subdomain
                proj.updated_at = now

            db.commit()

        publish_deployment_status(
            redis_client,
            str(deployment_id),
            DeploymentStatus.RUNNING,
            message="Application is live and serving traffic.",
        )
        for old_id in superseded_ids:
            publish_deployment_status(
                redis_client,
                old_id,
                DeploymentStatus.STOPPED,
                message="Replaced by active deployment.",
            )

        time.sleep(2)
        retire_old_deployments(
            docker_client=docker_client,
            project_id=str(project_id),
            active_container_id=container_id,
        )
    except Exception as err:
        logger.exception("Container %s failed health checks on start/restart: %s", container_id, err)
        try:
            failed_container = docker_client.containers.get(container_id)
            if failed_container.status == "running":
                failed_container.stop(timeout=5)
        except Exception:
            pass

        should_publish_crash = False
        with SessionLocal() as db:
            dep = db.get(Deployment, dep_uuid)
            if dep and dep.status == DeploymentStatus.DEPLOYING:
                dep.status = DeploymentStatus.CRASHED
                dep.updated_at = datetime.now(timezone.utc)
                db.commit()
                should_publish_crash = True

        if should_publish_crash:
            publish_deployment_status(
                redis_client,
                str(deployment_id),
                DeploymentStatus.CRASHED,
                message="Application failed health checks while booting.",
            )


def start_or_restart_deployment(
    deployment_id: uuid.UUID,
    user_id: str,
    db: Session,
    docker_client: docker.DockerClient,
    redis_client: redis.Redis,
    restart_if_running: bool = True,
) -> dict[str, str | bool]:
    deployment, project = _require_owned_deployment(deployment_id, user_id, db)

    if deployment.status in IN_PROGRESS_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Deployment is already building or booting.",
        )

    other_in_progress = db.scalar(
        select(Deployment).where(
            Deployment.project_id == project.id,
            Deployment.status.in_(list(IN_PROGRESS_STATUSES)),
        )
    )
    if other_in_progress:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Wait for the in-progress deployment to finish before changing active containers.",
        )

    container = _find_managed_container(docker_client, deployment, user_id)
    if container is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Container is no longer available on disk. Use Redeploy to build a fresh deployment.",
        )

    normalized_port = normalize_port(deployment.host_port or project.internal_port)
    was_active = (
        project.active_deployment_id == str(deployment.id)
        or (project.active_deployment_id is None and deployment.status in LIVE_STATUSES)
    )
    network_name = _resolve_deployment_network_name(container, deployment.id)

    try:
        docker_client.networks.get(network_name)
    except NotFound:
        docker_client.networks.create(
            name=network_name,
            driver="bridge",
            labels={
                "io.minipaas.project_id": str(project.id),
                "io.minipaas.deployment_id": str(deployment.id),
                "io.minipaas.user_id": str(project.user_id),
            },
        )

    container.reload()
    attached_nets = container.attrs.get("NetworkSettings", {}).get("Networks", {})
    if network_name not in attached_nets:
        try:
            docker_client.networks.get(network_name).connect(container)
        except APIError:
            pass

    is_restarting = container.status == "running" and restart_if_running

    # If restarting the currently live container in-place, take it out of live status while it reboots
    if was_active:
        remove_traefik_route(str(project.id))

    try:
        if container.status == "running":
            if restart_if_running:
                container.restart(timeout=5)
        else:
            container.start()
    except APIError as err:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed starting application container: {err.explanation or err}",
        ) from err

    time.sleep(1.5)
    container.reload()
    now = datetime.now(timezone.utc)
    if container.status != "running":
        deployment.status = DeploymentStatus.CRASHED
        deployment.updated_at = now
        if was_active:
            project.active_deployment_id = None
            project.updated_at = now
        db.commit()
        publish_deployment_status(
            redis_client,
            str(deployment.id),
            DeploymentStatus.CRASHED,
            message="Application exited immediately after starting.",
        )
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Application exited immediately after starting.",
        )

    # Mark deployment as DEPLOYING ("Booting") until wait_for_container_health passes!
    deployment.status = DeploymentStatus.DEPLOYING
    deployment.container_id = container.id
    deployment.container_name = container.name
    deployment.host_port = normalized_port
    deployment.updated_at = now
    if was_active:
        project.active_deployment_id = None
        project.updated_at = now
    db.commit()

    boot_msg = (
        f"Restarting application and verifying health (up to {settings.CONTAINER_BOOT_TIMEOUT_SECONDS // 60}m)..."
        if is_restarting
        else f"Starting application and verifying health (up to {settings.CONTAINER_BOOT_TIMEOUT_SECONDS // 60}m)..."
    )
    publish_deployment_status(
        redis_client,
        str(deployment.id),
        DeploymentStatus.DEPLOYING,
        message=boot_msg,
    )

    threading.Thread(
        target=_complete_container_boot_and_cutover,
        kwargs={
            "docker_client": docker_client,
            "redis_client": redis_client,
            "project_id": str(project.id),
            "deployment_id": str(deployment.id),
            "container_id": container.id,
            "container_name": container.name,
            "network_name": network_name,
            "port": normalized_port,
        },
        daemon=True,
    ).start()

    return {
        "id": str(deployment.id),
        "project_id": str(project.id),
        "status": DeploymentStatus.DEPLOYING.value,
        "is_active": False,
    }


def redeploy_deployment(
    deployment_id: uuid.UUID,
    user_id: str,
    db: Session,
    r: redis.Redis,
) -> dict[str, str]:
    _, project = _require_owned_deployment(deployment_id, user_id, db)
    created = create_deployment(
        project_id=project.id,
        user_id=user_id,
        db=db,
        r=r,
    )
    return {
        "id": str(created["id"]),
        "project_id": str(project.id),
        "status": str(created["status"]),
    }


def rollback_deployment(
    deployment_id: uuid.UUID,
    user_id: str,
    db: Session,
    docker_client: docker.DockerClient,
    redis_client: redis.Redis,
) -> dict[str, str | bool]:
    """
    One-Click Rollback (WIC-8):
    Keeps current live deployment serving traffic while booting the target stopped container
    (recreating from its local image if project env vars changed since it was built),
    then performs an atomic zero-downtime Traefik cutover once healthy.
    """
    deployment, project = _require_owned_deployment(deployment_id, user_id, db)

    if project.active_deployment_id == str(deployment.id) and deployment.status in LIVE_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This deployment is already the active live version.",
        )

    other_in_progress = db.scalar(
        select(Deployment).where(
            Deployment.project_id == project.id,
            Deployment.status.in_(list(IN_PROGRESS_STATUSES)),
        )
    )
    if other_in_progress:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Wait for the in-progress deployment to finish before rolling back.",
        )

    normalized_port = normalize_port(deployment.host_port or project.internal_port)
    env_changed_since_build = bool(
        project.env_updated_at and project.env_updated_at > deployment.created_at
    )

    # If env vars changed since this rollback target was created and its local image still exists,
    # recreate its container with the updated decrypted environment before starting health checks.
    if env_changed_since_build and deployment.image_tag:
        try:
            docker_client.images.get(deployment.image_tag)
            short_id = str(deployment.id).replace("-", "")[:12]
            network_name = f"minipaas-deploy-{short_id}"
            container_name = (
                deployment.container_name
                or f"minipaas-app-rollback-{short_id}"
            )
            labels = {
                "io.minipaas.project_id": str(project.id),
                "io.minipaas.deployment_id": str(deployment.id),
                "io.minipaas.user_id": str(project.user_id),
            }

            old_container = _find_managed_container(docker_client, deployment, user_id)
            if old_container is not None:
                old_container.remove(force=True)

            try:
                docker_client.networks.get(network_name)
            except NotFound:
                docker_client.networks.create(
                    name=network_name, driver="bridge", labels=labels
                )

            user_env = get_decrypted_project_env_dict(str(project.id))
            container_env = {
                **user_env,
                "PORT": str(normalized_port),
                "HOST": "0.0.0.0",
            }
            recreated = docker_client.containers.create(
                deployment.image_tag,
                name=container_name,
                runtime="runsc",
                network=network_name,
                environment=container_env,
                mem_limit="512m",
                memswap_limit="512m",
                nano_cpus=500_000_000,
                pids_limit=100,
                cap_drop=["ALL"],
                security_opt=["no-new-privileges:true"],
                privileged=False,
                labels=labels,
                healthcheck=build_health_check(normalized_port),
            )
            deployment.container_id = recreated.id
            deployment.container_name = container_name
            db.commit()
        except NotFound:
            pass

    return start_or_restart_deployment(
        deployment_id=deployment_id,
        user_id=user_id,
        db=db,
        docker_client=docker_client,
        redis_client=redis_client,
        restart_if_running=False,
    )


def save_deployment_build_logs(deployment_id: str, logs_text: str) -> None:
    """Persist build output to Postgres (capped to last 200 KB)."""
    dep_uuid = uuid.UUID(str(deployment_id))
    capped = logs_text[-200_000:] if len(logs_text) > 200_000 else logs_text
    with SessionLocal() as db:
        dep = db.get(Deployment, dep_uuid)
        if not dep:
            return
        dep.build_logs = capped
        dep.updated_at = datetime.now(timezone.utc)
        db.commit()


def get_deployment_logs(
    deployment_id: uuid.UUID,
    user_id: str,
    kind: str,
    tail: int,
    db: Session,
    docker_client: docker.DockerClient,
    redis_client: redis.Redis,
) -> dict:
    deployment, _ = _require_owned_deployment(deployment_id, user_id, db)
    safe_tail = max(20, min(tail, 2500))
    dep_status = deployment.status.value if deployment.status else "queued"

    if kind == "runtime":
        container = _find_managed_container(docker_client, deployment, user_id)
        if container is None:
            return {
                "kind": "runtime",
                "logs": "",
                "status": dep_status,
                "containerStatus": None,
                "available": False,
            }
        try:
            container.reload()
            raw_logs = container.logs(
                stdout=True,
                stderr=True,
                timestamps=True,
                tail=safe_tail,
            ).decode("utf-8", errors="replace")
            return {
                "kind": "runtime",
                "logs": raw_logs,
                "status": dep_status,
                "containerStatus": container.status,
                "available": True,
            }
        except APIError as err:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Unable to read runtime logs: {err.explanation or err}",
            ) from err

    # Default: kind == "build"
    logs_key = deployment_build_logs_key(str(deployment.id))
    redis_lines: list[str] = []
    try:
        raw_items = redis_client.lrange(logs_key, -safe_tail, -1)
        if raw_items:
            redis_lines = [
                item.decode("utf-8", errors="replace")
                if isinstance(item, bytes)
                else str(item)
                for item in raw_items
            ]
    except Exception:
        redis_lines = []

    if redis_lines:
        build_text = "\n".join(redis_lines)
    else:
        saved = deployment.build_logs or ""
        if saved:
            split_lines = saved.splitlines()
            build_text = "\n".join(split_lines[-safe_tail:])
        else:
            build_text = ""

    return {
        "kind": "build",
        "logs": build_text,
        "status": dep_status,
        "containerStatus": None,
        "available": bool(build_text),
    }


def delete_deployment(
    deployment_id: uuid.UUID,
    user_id: str,
    db: Session,
    docker_client: docker.DockerClient,
    redis_client: redis.Redis,
) -> dict[str, str]:
    deployment, project = _require_owned_deployment(deployment_id, user_id, db)

    if deployment.status in IN_PROGRESS_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot delete a deployment while it is building or booting.",
        )

    is_active = (
        project.active_deployment_id == str(deployment.id)
        or (project.active_deployment_id is None and deployment.status in LIVE_STATUSES)
    )

    cleanup_deployment_resources(
        docker_client=docker_client,
        container_id_or_name=deployment.container_id or deployment.container_name,
        deployment_id=str(deployment.id),
        project_id=str(project.id),
        remove_route=is_active,
        remove_image=True,
    )

    try:
        redis_client.delete(
            deployment_events_key(str(deployment.id)),
            deployment_build_logs_key(str(deployment.id)),
        )
    except Exception:
        pass

    deleted_id = str(deployment.id)
    proj_id_str = str(project.id)

    if is_active:
        project.active_deployment_id = None
        project.updated_at = datetime.now(timezone.utc)

    db.delete(deployment)
    db.commit()

    return {
        "id": deleted_id,
        "project_id": proj_id_str,
        "status": "deleted",
    }


def delete_project(
    project_id: uuid.UUID,
    user_id: str,
    db: Session,
    docker_client: docker.DockerClient,
    redis_client: redis.Redis,
) -> dict[str, str]:
    project = _require_owned_project(project_id, user_id, db)
    proj_id_str = str(project.id)

    deployments_list = list(
        db.scalars(
            select(Deployment).where(Deployment.project_id == project.id)
        ).all()
    )
    if any(d.status in IN_PROGRESS_STATUSES for d in deployments_list):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Wait for the active deployment build to finish before deleting this project.",
        )

    # 1. Remove Traefik dynamic YAML route first
    remove_traefik_route(proj_id_str)

    # 2. Clean up every recorded deployment's container, image, Traefik attachment, and bridge network
    for dep in deployments_list:
        cleanup_deployment_resources(
            docker_client=docker_client,
            container_id_or_name=dep.container_id or dep.container_name,
            deployment_id=str(dep.id),
            project_id=proj_id_str,
            remove_route=False,
            remove_image=True,
        )
        try:
            redis_client.delete(
                deployment_events_key(str(dep.id)),
                deployment_build_logs_key(str(dep.id)),
            )
        except Exception:
            pass

    # 3. Sweep any stray containers or networks labeled with io.minipaas.project_id
    try:
        labeled_containers = docker_client.containers.list(
            all=True,
            filters={"label": f"io.minipaas.project_id={proj_id_str}"},
        )
        for c in labeled_containers:
            cleanup_deployment_resources(
                docker_client=docker_client,
                container_id_or_name=c.id,
                deployment_id=(c.labels or {}).get("io.minipaas.deployment_id"),
                project_id=proj_id_str,
                remove_route=False,
                remove_image=True,
            )
    except Exception as err:
        logger.warning("Stray container cleanup warning for project %s: %s", proj_id_str, err)

    # 4. Delete project from Postgres (ON DELETE CASCADE removes deployments & env_vars)
    db.delete(project)
    db.commit()

    return {
        "id": proj_id_str,
        "status": "deleted",
    }
