import json
import time
from docker.errors import NotFound

from app.api.deps import get_redis, get_docker
from app.clients import docker_engine
from app.core.redis_keys import build_health_check_key
from app.models import DeploymentStatus
from app.services.deployer import update_deployment
from app.services.events import publish_deployment_status

redis_client = get_redis()
docker_client = get_docker()


def wait_for_container_health(container_id: str, max_wait: int = 45) -> bool:
    try:
        container = docker_client.containers.get(container_id)
        container.reload()
    except NotFound:
        return False
    if not container.name.startswith("minipaas-app-"):
        raise Exception("Invalid Container -> not a minipaas-app")

    deadline = time.time() + max_wait

    while time.time() < deadline:
        container.reload()
        status = container.status
        health = container.health

        if status in ("exited", "dead"):
            logs = container.logs(tail=30).decode("utf-8", errors="ignore")
            raise RuntimeError(f"Container Creased status={status}. Logs ({logs})")

        if health == "healthy":
            return True

        if health == "unhealthy":
            health_logs = container.attrs.get("State", {}).get("Health", {}).get("Log", [])
            last_err = health_logs[-1].get("Output", "") if health_logs else "No output"
            raise RuntimeError(f"Container became  unhealthy: {last_err}")

        time.sleep(2)
    raise TimeoutError(f"Container did not become healthy  within {max_wait} sections.")


print("Health Check and Route Update Worker Has Started")

while True:
    try:
        result = redis_client.brpop(
            build_health_check_key(),
            timeout=5
        )
        if result is None:
            continue

        queue_name, raw_job = result
        job = json.loads(raw_job)
        print(f"Health Check JOB, {job}")

        container_id = job["container_id"]
        project_id = job["project_id"]
        deployment_id = job["deployment_id"]
        container_name = job["container_name"]
        port = int(job["port"])

        is_healthy = wait_for_container_health(
            container_id
        )

        if not is_healthy:
            raise Exception("Container was unable to start")

        docker_engine.write_traefik_route(
            project_id=project_id,
            container_name=container_name,
            port=port
        )

        docker_engine.update_project_route(
            subdomain=f"{project_id}.localhost:80",
            active_deployment_id=deployment_id,
            project_id=project_id,
        )

        update_deployment(
            deployment_id=deployment_id,
            status=DeploymentStatus.RUNNING,
            container_name=container_name,
            host_port=port,
            container_id=container_id,
            user_id=None,
        )

        publish_deployment_status(
            redis_client,
            deployment_id,
            DeploymentStatus.RUNNING,
        )

        time.sleep(3)

        docker_engine.retire_old_deployments(
            docker_client=docker_client,
            project_id=project_id,
            active_container_id=container_id
        )

        docker_client.images.prune(filters={"dangling": True})
        docker_client.api.prune_builds(filters={"until": "24h"})

    except Exception as error:
        update_deployment(
            deployment_id=deployment_id,
            status=DeploymentStatus.FAILED,
            container_name=None,
            host_port=None,
            container_id=None,
            user_id=None,
        )
        publish_deployment_status(
            redis_client,
            deployment_id,
            DeploymentStatus.FAILED,
        )
        print(error)
