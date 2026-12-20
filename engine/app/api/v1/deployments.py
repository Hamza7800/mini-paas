import asyncio
import json
import logging
import uuid

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from fastapi.responses import StreamingResponse
from redis.exceptions import RedisError, TimeoutError as RedisTimeoutError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db, get_redis
from app.clients.docker_engine import build_project_subdomain, normalize_port
from app.core.redis_keys import deployment_events_key
from app.db.session import SessionLocal
from app.models import Deployment, DeploymentStatus, Project, User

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
        "project_id": str(project.id),
        "project_name": project.name,
        "repo_url": project.repo_url,
        "internal_port": internal_port,
        "port": internal_port,
        "status": deployment.status.value if deployment.status else "queued",
        "image_tag": deployment.image_tag,
        "image_digest": deployment.image_digest,
        "git_commit": deployment.git_commit,
        "container_name": deployment.container_name,
        "container_id": deployment.container_id,
        "host_port": deployment.host_port or internal_port,
        "subdomain": cleaned_subdomain,
        "active_deployment_id": resolved_active_id,
        "is_active": is_active,
        "live_url": deployment_live_url,
        "project_live_url": project_live_url,
        "created_at": deployment.created_at,
        "updated_at": deployment.updated_at,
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
        cursor = last_event_id or "0-0"
        last_emitted_status: str | None = None

        # If DB is already terminal before streaming starts, emit authoritative state immediately if stream is empty
        if initial_status in TERMINAL_STATUS_VALUES and not last_event_id:
            existing = await asyncio.to_thread(
                redis_client.xrevrange, stream_key, count=1
            )
            if not existing:
                payload = {
                    "type": "status_changed",
                    "deployment_id": str(dep_uuid),
                    "status": initial_status,
                }
                yield f"event: deployment\ndata: {json.dumps(payload)}\n\n"
                return

        while not await request.is_disconnected():
            try:
                messages = await asyncio.to_thread(
                    redis_client.xread,
                    {stream_key: cursor},
                    count=20,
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

                    def decode(value: bytes | str) -> str:
                        if isinstance(value, bytes):
                            return value.decode("utf-8")
                        return str(value)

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
