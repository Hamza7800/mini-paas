import logging
import re
import redis

from app.core.redis_keys import deployment_events_key
from app.models import DeploymentStatus

logger = logging.getLogger(__name__)

_PATH_PATTERN = re.compile(r"(/[a-zA-Z0-9._-]+){3,}|([A-Za-z]:\\[a-zA-Z0-9._\\-]+)")


def sanitize_public_message(message: str) -> str:
    cleaned = _PATH_PATTERN.sub("[path]", message).strip()
    first_line = cleaned.splitlines()[0].strip() if cleaned else ""
    return (first_line or cleaned)[:240]


def publish_deployment_status(
    redis_client: redis.Redis,
    deployment_id: str,
    status: DeploymentStatus,
    message: str | None = None,
) -> None:
    try:
        stream_key = deployment_events_key(str(deployment_id))
        payload: dict[str, str] = {
            "type": "status_changed",
            "deployment_id": str(deployment_id),
            "status": status.value,
        }
        if message:
            payload["message"] = sanitize_public_message(message)

        event_id = redis_client.xadd(
            stream_key,
            payload,
            maxlen=500,
            approximate=True,
        )
        logger.info("Published deployment event %s (%s) -> %s", deployment_id, status.value, event_id)
    except Exception as err:
        logger.warning("Failed to publish deployment event for %s: %s", deployment_id, err)
