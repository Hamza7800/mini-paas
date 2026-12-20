import json
import logging

from app.api.deps import get_docker, get_redis
from app.clients import docker_engine
from app.core.config import settings
from app.core.redis_keys import build_health_check_key
from app.models import DeploymentStatus
from app.services.deployer import (
    promote_deployment_and_cutover,
    update_deployment,
    wait_for_container_health,
)
from app.services.events import publish_deployment_status

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("minipaas.health_worker")


def run_legacy_health_worker() -> None:
    logger.info(
        "Note: app.workers.worker now handles health checks & zero-downtime cutover directly. "
        "Listening on %s only to drain any legacy queued jobs (timeout=%ss).",
        build_health_check_key(),
        settings.CONTAINER_BOOT_TIMEOUT_SECONDS,
    )
    redis_client = get_redis()
    docker_client = get_docker()

    while True:
        try:
            result = redis_client.brpop(build_health_check_key(), timeout=5)
        except Exception as err:
            logger.warning("Redis poll error: %s", err)
            continue

        if result is None:
            continue

        _, raw_job = result
        deployment_id: str | None = None
        project_id: str | None = None
        container_id: str | None = None
        cutover_completed = False

        try:
            job = json.loads(raw_job)
            container_id = str(job["container_id"])
            project_id = str(job["project_id"])
            deployment_id = str(job["deployment_id"])
            container_name = str(job["container_name"])
            port = docker_engine.normalize_port(job.get("port"))

            wait_for_container_health(
                docker_client=docker_client,
                container_id=container_id,
                max_wait=settings.CONTAINER_BOOT_TIMEOUT_SECONDS,
            )

            promote_deployment_and_cutover(
                docker_client=docker_client,
                redis_client=redis_client,
                project_id=project_id,
                deployment_id=deployment_id,
                container_id=container_id,
                container_name=container_name,
                port=port,
            )
            cutover_completed = True
        except Exception as error:
            logger.exception("Legacy health-check job failed: %s", error)
            if not cutover_completed and deployment_id:
                docker_engine.cleanup_deployment_resources(
                    docker_client=docker_client,
                    container_id_or_name=container_id,
                    deployment_id=deployment_id,
                    project_id=project_id,
                    remove_route=False,
                )
                update_deployment(
                    deployment_id=deployment_id,
                    status=DeploymentStatus.FAILED,
                    user_id=None,
                )
                publish_deployment_status(
                    redis_client,
                    deployment_id,
                    DeploymentStatus.FAILED,
                    message=str(error),
                )


if __name__ == "__main__":
    run_legacy_health_worker()
