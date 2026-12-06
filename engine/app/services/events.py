import redis

from app.models import DeploymentStatus


def publish_deployment_status(
        redis_client: redis.Redis,
        deployment_id: str,
        status: DeploymentStatus
):
    try:
        redis_client.xadd(
            f"minipass:events:{deployment_id}",
            {
                "type": "status_changed",
                "deployment_id": deployment_id,
                "status": status.value
            },
            maxlen=500,
            approximate=True,
        )
    except Exception as err:
        print(f"Failed to publish deployment event: {error}")
