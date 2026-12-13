import asyncio
import json
import logging
from fastapi import APIRouter, HTTPException, status, Depends, Request, Header
from sqlalchemy.orm import Session
from sqlalchemy import select
from fastapi.responses import StreamingResponse
from redis.exceptions import RedisError, TimeoutError as RedisTimeoutError
from app.core.redis_keys import deployment_events_key
from app.api.deps import get_db, get_redis, get_current_user
from app.models import Deployment, User, Project
from app.api.deps import get_current_user, get_db, get_redis

router = APIRouter()
logger = logging.getLogger(__name__)


@router.get("/{deployment_id}")
def deployments_details(deployment_id: str, db: Session = Depends(get_db)):
    deployment = db.get(Deployment, deployment_id)
    if not deployment:
        raise HTTPException(status_code=404, detail="Deployment not found")

    return deployment


@router.get("/{deployment_id}/events")
async def deployment_events(
        deployment_id: str,
        request: Request,
        last_event_id: str | None = Header(
            default=None,
            alias="Last-Event-ID",
        ),
        db: Session = Depends(get_db),
        redis_client=Depends(get_redis),
        current_user: User = Depends(get_current_user),
):
    deployment = db.scalar(
        select(Deployment)
        .join(Project, Deployment.project_id == Project.id)
        .where(
            Deployment.id == deployment_id,
            Project.user_id == current_user.id,
        )
    )

    if not deployment:
        raise HTTPException(
            status_code=404,
            detail="Deployment not found",
        )

    stream_key = deployment_events_key(deployment_id)

    async def event_generator():
        cursor = last_event_id or "0-0"

        terminal_statuses = {
            "RUNNING",
            "FAILED",
            "CANCELLED",
        }

        while not await request.is_disconnected():
            try:
                messages = await asyncio.to_thread(
                    redis_client.xread,
                    {stream_key: cursor},
                    count=10,
                    block=15000,
                )

            except RedisTimeoutError:
                logger.warning(
                    "Redis XREAD timed out for deployment %s",
                    deployment_id,
                )
                yield ": keep-alive\n\n"
                continue

            except RedisError:
                logger.exception(
                    "Redis error while streaming deployment %s",
                    deployment_id,
                )
                yield ": keep-alive\n\n"
                await asyncio.sleep(2)
                continue

            if not messages:
                yield ": keep-alive\n\n"
                continue

            for _, entries in messages:
                for message_id, fields in entries:

                    def decode(value):
                        if isinstance(value, bytes):
                            return value.decode("utf-8")
                        return str(value)

                    cursor = decode(message_id)

                    payload = {
                        decode(key): decode(value) for key, value in fields.items()
                    }

                    yield (
                        f"id: {cursor}\n"
                        f"event: deployment\n"
                        f"data: {json.dumps(payload)}\n\n"
                    )

                    if payload.get("status", "").upper() in terminal_statuses:
                        return

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )
