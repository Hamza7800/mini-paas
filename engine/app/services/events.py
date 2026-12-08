import redis

from app.models import DeploymentStatus
from app.core.redis_keys import deployment_events_key


def publish_deployment_status(
    redis_client: redis.Redis, deployment_id: str, status: DeploymentStatus
):
    try:
        stream_key = deployment_events_key(deployment_id)
        event_id = redis_client.xadd(
            stream_key,
            {
                "type": "status_changed",
                "deployment_id": deployment_id,
                "status": status.value,
            },
            maxlen=500,
            approximate=True,
        )
        print(f"Published deployment event: {status.value}, ID: {event_id}")
    except Exception as err:
        print(f"Failed to publish deployment event: {err}")
