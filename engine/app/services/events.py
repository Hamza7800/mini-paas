import logging
import re
import redis

from app.core.redis_keys import deployment_build_logs_key, deployment_events_key
from app.models import DeploymentStatus

logger = logging.getLogger(__name__)

_PATH_PATTERN = re.compile(r"(/[a-zA-Z0-9._-]+){3,}|([A-Za-z]:\\[a-zA-Z0-9._\\-]+)")
_BUILD_LOG_TTL_SECONDS = 86400
_MAX_BUILD_LOG_LINES = 2500


def sanitize_public_message(message: str) -> str:
    cleaned = _PATH_PATTERN.sub("[path]", message).strip()
    first_line = cleaned.splitlines()[0].strip() if cleaned else ""
    return (first_line or cleaned)[:240]


def sanitize_build_log_line(
    line: str, secret_values: list[str] | None = None
) -> str:
    cleaned = line.rstrip("\r\n")
    if secret_values:
        for secret in secret_values:
            if secret and len(secret) >= 4 and secret in cleaned:
                cleaned = cleaned.replace(secret, "[REDACTED]")
    return cleaned[:2000]


def append_build_log_line(
    redis_client: redis.Redis,
    deployment_id: str,
    line: str,
    secret_values: list[str] | None = None,
) -> str:
    cleaned = sanitize_build_log_line(line, secret_values=secret_values)
    if not cleaned:
        return ""

    dep_id_str = str(deployment_id)
    logs_key = deployment_build_logs_key(dep_id_str)
    stream_key = deployment_events_key(dep_id_str)

    try:
        pipe = redis_client.pipeline(transaction=False)
        pipe.rpush(logs_key, cleaned)
        pipe.ltrim(logs_key, -_MAX_BUILD_LOG_LINES, -1)
        pipe.expire(logs_key, _BUILD_LOG_TTL_SECONDS)
        pipe.xadd(
            stream_key,
            {
                "type": "build_log",
                "deployment_id": dep_id_str,
                "line": cleaned,
            },
            maxlen=3000,
            approximate=True,
        )
        pipe.execute()
    except Exception as err:
        logger.debug("Failed streaming build log line for %s: %s", dep_id_str, err)

    return cleaned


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
            maxlen=3000,
            approximate=True,
        )
        logger.info(
            "Published deployment event %s (%s) -> %s",
            deployment_id,
            status.value,
            event_id,
        )
    except Exception as err:
        logger.warning(
            "Failed to publish deployment event for %s: %s", deployment_id, err
        )
