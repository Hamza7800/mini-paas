import logging
import redis

from app.core.redis_keys import deployment_events_key
from app.models import DeploymentStatus

logger = logging.getLogger(__name__)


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
            payload["message"] = message[:500]

        event_id = redis_client.xadd(
            stream_key,
            payload,
            maxlen=500,
            approximate=True,
        )
        logger.info("Published deployment event %s (%s) -> %s", deployment_id, status.value, event_id)
    except Exception as err:
        logger.warning("Failed to publish deployment event for %s: %s", deployment_id, err)
