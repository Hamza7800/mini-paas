import asyncio
import json
import logging
from typing import Literal
import uuid

import docker
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status
from fastapi.responses import StreamingResponse
import redis
from redis.exceptions import RedisError, TimeoutError as RedisTimeoutError
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db, get_docker, get_redis
from app.clients.docker_engine import build_project_subdomain, normalize_port
from app.core.redis_keys import deployment_events_key
from app.db.session import SessionLocal
from app.models import Deployment, DeploymentStatus, Project, User
from app.schemas.common import ApiResponse
from app.schemas.deployment import (
    DeploymentActionResult,
    DeploymentDeleteResult,
    DeploymentLogsData,
    RedeployResult,
)
from app.services import deployer

router = APIRouter()
logger = logging.getLogger(__name__)

LIVE_STATUSES = {DeploymentStatus.RUNNING, DeploymentStatus.ACTIVE}
TERMINAL_STATUS_VALUES = {
    DeploymentStatus.RUNNING.value,
    DeploymentStatus.ACTIVE.value,
    DeploymentStatus.FAILED.value,
    DeploymentStatus.CANCELED.value,
    DeploymentStatus.CRASHED.value,
    DeploymentStatus.EXITED.value,
    DeploymentStatus.STOPPED.value,
}


def _parse_uuid(raw_id: str) -> uuid.UUID:
    try:
        return uuid.UUID(str(raw_id))
    except ValueError as err:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Deployment not found",
        ) from err


def _get_authorized_deployment(
    dep_uuid: uuid.UUID, user_id: str, db: Session
) -> tuple[Deployment, Project]:
    deployment = db.get(Deployment, dep_uuid)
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
            detail="You do not have permission to access this deployment",
        )

    return deployment, project


def _get_db_status_value(dep_uuid: uuid.UUID) -> str | None:
    with SessionLocal() as db:
        dep = db.get(Deployment, dep_uuid)
        if not dep or not dep.status:
            return None
        return dep.status.value


@router.get("/{deployment_id}")
def deployments_details(
    deployment_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    dep_uuid = _parse_uuid(deployment_id)
    deployment, project = _get_authorized_deployment(dep_uuid, current_user.id, db)

    # Resolve currently active (live) deployment for this project
    resolved_active_id: str | None = None
    if project.active_deployment_id:
        try:
            active_cand = db.get(Deployment, uuid.UUID(project.active_deployment_id))
            if (
                active_cand
                and active_cand.project_id == project.id
                and active_cand.status in LIVE_STATUSES
            ):
                resolved_active_id = str(active_cand.id)
        except ValueError:
            resolved_active_id = None

    if resolved_active_id is None:
        fallback_live = db.scalar(
            select(Deployment)
            .where(
                Deployment.project_id == project.id,
                Deployment.status.in_(list(LIVE_STATUSES)),
            )
            .order_by(Deployment.created_at.desc())
        )
        if fallback_live:
            resolved_active_id = str(fallback_live.id)

    deployment_number = (
        db.scalar(
            select(func.count(Deployment.id)).where(
                Deployment.project_id == project.id,
                Deployment.created_at <= deployment.created_at,
            )
        )
        or 1
    )

    is_active = bool(resolved_active_id and resolved_active_id == str(deployment.id))
    cleaned_subdomain = (
        project.subdomain.removesuffix(":80") if project.subdomain else None
    )
    if resolved_active_id and not cleaned_subdomain:
        cleaned_subdomain = build_project_subdomain(str(project.id))

    project_live_url = (
        f"http://{cleaned_subdomain}"
        if (cleaned_subdomain and resolved_active_id)
        else None
    )
    deployment_live_url = project_live_url if is_active else None
    internal_port = normalize_port(project.internal_port)

    return {
        "id": str(deployment.id),
        "deployment_number": int(deployment_number),
        "project_id": str(project.id),
        "project_name": project.name,
        "repo_url": project.repo_url,
        "stack": project.stack or "node",
        "internal_port": internal_port,
        "port": internal_port,
        "status": deployment.status.value if deployment.status else "queued",
        "has_container": bool(deployment.container_id or deployment.container_name),
        "host_port": deployment.host_port or internal_port,
        "subdomain": cleaned_subdomain,
        "active_deployment_id": resolved_active_id,
        "is_active": is_active,
        "live_url": deployment_live_url,
        "project_live_url": project_live_url,
        "created_at": deployment.created_at,
        "updated_at": deployment.updated_at,
    }


@router.post(
    "/{deployment_id}/stop",
    response_model=ApiResponse[DeploymentActionResult],
)
def stop_deployment_route(
    deployment_id: str,
    db: Session = Depends(get_db),
    docker_client: docker.DockerClient = Depends(get_docker),
    redis_client: redis.Redis = Depends(get_redis),
    current_user: User = Depends(get_current_user),
):
    dep_uuid = _parse_uuid(deployment_id)
    result = deployer.stop_deployment(
        deployment_id=dep_uuid,
        user_id=current_user.id,
        db=db,
        docker_client=docker_client,
        redis_client=redis_client,
    )
    return {
        "success": True,
        "message": "Application stopped",
        "data": result,
    }


@router.post(
    "/{deployment_id}/start",
    response_model=ApiResponse[DeploymentActionResult],
)
def start_deployment_route(
    deployment_id: str,
    db: Session = Depends(get_db),
    docker_client: docker.DockerClient = Depends(get_docker),
    redis_client: redis.Redis = Depends(get_redis),
    current_user: User = Depends(get_current_user),
):
    dep_uuid = _parse_uuid(deployment_id)
    result = deployer.start_or_restart_deployment(
        deployment_id=dep_uuid,
        user_id=current_user.id,
        db=db,
        docker_client=docker_client,
        redis_client=redis_client,
        restart_if_running=False,
    )
    return {
        "success": True,
        "message": "Starting application — waiting for health check",
        "data": result,
    }


@router.post(
    "/{deployment_id}/restart",
    response_model=ApiResponse[DeploymentActionResult],
)
def restart_deployment_route(
    deployment_id: str,
    db: Session = Depends(get_db),
    docker_client: docker.DockerClient = Depends(get_docker),
    redis_client: redis.Redis = Depends(get_redis),
    current_user: User = Depends(get_current_user),
):
    dep_uuid = _parse_uuid(deployment_id)
    result = deployer.start_or_restart_deployment(
        deployment_id=dep_uuid,
        user_id=current_user.id,
        db=db,
        docker_client=docker_client,
        redis_client=redis_client,
        restart_if_running=True,
    )
    return {
        "success": True,
        "message": "Restarting application — waiting for health check",
        "data": result,
    }


@router.post(
    "/{deployment_id}/redeploy",
    response_model=ApiResponse[RedeployResult],
)
def redeploy_deployment_route(
    deployment_id: str,
    db: Session = Depends(get_db),
    redis_client: redis.Redis = Depends(get_redis),
    current_user: User = Depends(get_current_user),
):
    dep_uuid = _parse_uuid(deployment_id)
    result = deployer.redeploy_deployment(
        deployment_id=dep_uuid,
        user_id=current_user.id,
        db=db,
        r=redis_client,
    )
    return {
        "success": True,
        "message": "Redeployment queued",
        "data": result,
    }


@router.post(
    "/{deployment_id}/rollback",
    response_model=ApiResponse[DeploymentActionResult],
)
def rollback_deployment_route(
    deployment_id: str,
    db: Session = Depends(get_db),
    docker_client: docker.DockerClient = Depends(get_docker),
    redis_client: redis.Redis = Depends(get_redis),
    current_user: User = Depends(get_current_user),
):
    dep_uuid = _parse_uuid(deployment_id)
    result = deployer.rollback_deployment(
        deployment_id=dep_uuid,
        user_id=current_user.id,
        db=db,
        docker_client=docker_client,
        redis_client=redis_client,
    )
    return {
        "success": True,
        "message": "Rolling back — starting previous container and verifying health",
        "data": result,
    }


@router.get(
    "/{deployment_id}/logs",
    response_model=ApiResponse[DeploymentLogsData],
)
def get_deployment_logs_route(
    deployment_id: str,
    kind: Literal["build", "runtime"] = Query(default="build"),
    tail: int = Query(default=400, ge=20, le=2500),
    db: Session = Depends(get_db),
    docker_client: docker.DockerClient = Depends(get_docker),
    redis_client: redis.Redis = Depends(get_redis),
    current_user: User = Depends(get_current_user),
):
    dep_uuid = _parse_uuid(deployment_id)
    data = deployer.get_deployment_logs(
        deployment_id=dep_uuid,
        user_id=current_user.id,
        kind=kind,
        tail=tail,
        db=db,
        docker_client=docker_client,
        redis_client=redis_client,
    )
    return {
        "success": True,
        "message": "Logs fetched",
        "data": data,
    }


@router.delete(
    "/{deployment_id}",
    response_model=ApiResponse[DeploymentDeleteResult],
)
def delete_deployment_route(
    deployment_id: str,
    db: Session = Depends(get_db),
    docker_client: docker.DockerClient = Depends(get_docker),
    redis_client: redis.Redis = Depends(get_redis),
    current_user: User = Depends(get_current_user),
):
    dep_uuid = _parse_uuid(deployment_id)
    result = deployer.delete_deployment(
        deployment_id=dep_uuid,
        user_id=current_user.id,
        db=db,
        docker_client=docker_client,
        redis_client=redis_client,
    )
    return {
        "success": True,
        "message": "Deployment and container resources deleted",
        "data": result,
    }


@router.get("/{deployment_id}/events")
async def deployment_events(
    deployment_id: str,
    request: Request,
    last_event_id: str | None = Header(default=None, alias="Last-Event-ID"),
    redis_client=Depends(get_redis),
    current_user: User = Depends(get_current_user),
):
    dep_uuid = _parse_uuid(deployment_id)

    # Short-lived DB check so we do NOT hold a SQLAlchemy pool connection open for 15 minutes
    with SessionLocal() as db:
        deployment, _ = _get_authorized_deployment(dep_uuid, current_user.id, db)
        initial_status = deployment.status.value if deployment.status else "queued"

    stream_key = deployment_events_key(str(dep_uuid))

    async def event_generator():
        def decode(value: bytes | str) -> str:
            if isinstance(value, bytes):
                return value.decode("utf-8")
            return str(value)

        cursor = last_event_id or "0-0"
        last_emitted_status: str | None = None

        # On fresh SSE connection (no Last-Event-ID), anchor cursor to the latest stream entry
        # so restarted/resumed deployments never replay stale terminal events from an earlier run.
        if not last_event_id:
            latest_entries = await asyncio.to_thread(
                redis_client.xrevrange, stream_key, count=1
            )
            if latest_entries:
                latest_id_raw, latest_fields_raw = latest_entries[0]
                cursor = decode(latest_id_raw)
                latest_payload = {
                    decode(k): decode(v) for k, v in latest_fields_raw.items()
                }
                latest_type = latest_payload.get("type", "")
                latest_status = latest_payload.get("status", "").lower()

                # Anchor cursor at the latest stream entry and emit authoritative status snapshot
                if (
                    latest_type == "build_log"
                    or (
                        initial_status not in TERMINAL_STATUS_VALUES
                        and latest_status in TERMINAL_STATUS_VALUES
                    )
                ):
                    synth = {
                        "type": "status_changed",
                        "deployment_id": str(dep_uuid),
                        "status": initial_status,
                    }
                    last_emitted_status = initial_status
                    yield f"id: {cursor}\nevent: deployment\ndata: {json.dumps(synth)}\n\n"
                    if initial_status in TERMINAL_STATUS_VALUES:
                        return
                else:
                    last_emitted_status = latest_status or initial_status
                    yield f"id: {cursor}\nevent: deployment\ndata: {json.dumps(latest_payload)}\n\n"
                    if initial_status in TERMINAL_STATUS_VALUES and (
                        latest_status in TERMINAL_STATUS_VALUES
                    ):
                        return
            else:
                synth = {
                    "type": "status_changed",
                    "deployment_id": str(dep_uuid),
                    "status": initial_status,
                }
                last_emitted_status = initial_status
                yield f"event: deployment\ndata: {json.dumps(synth)}\n\n"
                if initial_status in TERMINAL_STATUS_VALUES:
                    return

        while not await request.is_disconnected():
            try:
                messages = await asyncio.to_thread(
                    redis_client.xread,
                    {stream_key: cursor},
                    count=100,
                    block=10000,
                )
            except RedisTimeoutError:
                yield ": keep-alive\n\n"
                continue
            except RedisError:
                logger.exception(
                    "Redis error while streaming deployment %s", deployment_id
                )
                yield ": keep-alive\n\n"
                await asyncio.sleep(2)
                continue

            if not messages:
                # Reconcile with Postgres in case a terminal transition happened outside Redis stream
                db_status = await asyncio.to_thread(_get_db_status_value, dep_uuid)
                if db_status and db_status != last_emitted_status:
                    last_emitted_status = db_status
                    payload = {
                        "type": "status_changed",
                        "deployment_id": str(dep_uuid),
                        "status": db_status,
                    }
                    yield f"event: deployment\ndata: {json.dumps(payload)}\n\n"
                    if db_status in TERMINAL_STATUS_VALUES:
                        return

                yield ": keep-alive\n\n"
                continue

            for _, entries in messages:
                for message_id, fields in entries:
                    cursor = decode(message_id)
                    payload = {
                        decode(key): decode(value) for key, value in fields.items()
                    }
                    status_val = payload.get("status", "").lower()
                    if status_val:
                        last_emitted_status = status_val

                    yield (
                        f"id: {cursor}\n"
                        f"event: deployment\n"
                        f"data: {json.dumps(payload)}\n\n"
                    )

                    if status_val in TERMINAL_STATUS_VALUES:
                        return

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )
