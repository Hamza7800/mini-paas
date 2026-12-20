from datetime import datetime, timezone
import json
import logging
from pathlib import Path
import shutil
import time

from app.api.deps import get_docker, get_redis
from app.clients import docker_engine
from app.core.config import settings
from app.core.redis_keys import build_queue_key
from app.models.deployments import DeploymentStatus
from app.services.deployer import (
    build_and_run,
    promote_deployment_and_cutover,
    resolve_project_owner_and_port,
    save_deployment_build_logs,
    update_deployment,
    wait_for_container_health,
)
from app.services.env_vars import get_decrypted_project_env_dict
from app.services.events import (
    append_build_log_line,
    publish_deployment_status,
    sanitize_public_message,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("minipaas.worker")


def _ts() -> str:
    return datetime.now(timezone.utc).strftime("%H:%M:%S")


def process_deployment_job(job: dict, docker_client, redis_client) -> None:
    deployment_id = str(job["id"])
    project_id = str(job["project_id"])
    repo_url = str(job["repo_url"])

    owner_id, project_port, project_stack = resolve_project_owner_and_port(project_id)
    user_id = str(job.get("user_id") or owner_id or "")
    stack = str(job.get("stack") or project_stack or "node")
    default_port = 8000 if stack == "python" else 3000
    port = docker_engine.normalize_port(
        job.get("port") or project_port, default=default_port
    )

    # Load secret values solely for redacting any accidental appearances in build logs
    secret_values = list(get_decrypted_project_env_dict(project_id).values())
    accumulated_logs: list[str] = []
    last_db_flush = time.monotonic()

    def record_log(raw_line: str, force_flush: bool = False) -> None:
        nonlocal last_db_flush
        for sub_line in raw_line.splitlines():
            cleaned = append_build_log_line(
                redis_client=redis_client,
                deployment_id=deployment_id,
                line=sub_line,
                secret_values=secret_values,
            )
            if cleaned:
                accumulated_logs.append(cleaned)
                if len(accumulated_logs) > 2500:
                    del accumulated_logs[:-2500]
                print(cleaned)

        now_mono = time.monotonic()
        if force_flush or (now_mono - last_db_flush >= 3.0):
            last_db_flush = now_mono
            save_deployment_build_logs(deployment_id, "\n".join(accumulated_logs))

    build_dir: Path | None = None
    started_container_id: str | None = None
    cutover_completed = False

    try:
        # 1. Cloning repository
        update_deployment(
            deployment_id=deployment_id,
            status=DeploymentStatus.CLONING,
            host_port=port,
            user_id=None,
        )
        publish_deployment_status(
            redis_client,
            deployment_id,
            DeploymentStatus.CLONING,
            message="Cloning repository...",
        )
        record_log(
            f"[{_ts()}] ▶ Stage 1/4: Cloning public repository ({stack})...",
            force_flush=True,
        )

        build_dir, repo_name = docker_engine.clone_repo(
            repo_url, deployment_id, on_log=record_log
        )
        record_log(f"[{_ts()}] ✓ Repository cloned successfully.", force_flush=True)

        # 2. Building image with BuildKit CLI
        update_deployment(
            deployment_id=deployment_id,
            status=DeploymentStatus.BUILDING,
            host_port=port,
            user_id=None,
        )
        publish_deployment_status(
            redis_client,
            deployment_id,
            DeploymentStatus.BUILDING,
            message="Building application image...",
        )
        record_log(
            f"[{_ts()}] ▶ Stage 2/4: Verifying {stack} stack & building container image...",
            force_flush=True,
        )

        docker_engine.prepare_dockerfile(build_dir, stack, port=port)

        container_info = build_and_run(
            build_dir=build_dir,
            repo_name=f"{repo_name}-{deployment_id[:8]}",
            deployment_id=deployment_id,
            project_id=project_id,
            docker_client=docker_client,
            port=port,
            user_id=user_id,
            on_log=record_log,
        )
        started_container_id = str(container_info["container_id"])
        container_name = str(container_info["container_name"])
        image_tag = str(container_info["image_tag"])
        record_log(
            f"[{_ts()}] ✓ Image built and sandboxed container started (port {port}).",
            force_flush=True,
        )

        # 3. Booting & waiting for container health checks (previous live container stays live!)
        update_deployment(
            deployment_id=deployment_id,
            status=DeploymentStatus.DEPLOYING,
            container_name=container_name,
            container_id=started_container_id,
            image_tag=image_tag,
            host_port=port,
            user_id=None,
        )
        publish_deployment_status(
            redis_client,
            deployment_id,
            DeploymentStatus.DEPLOYING,
            message=(
                f"Starting application and verifying health (up to "
                f"{settings.CONTAINER_BOOT_TIMEOUT_SECONDS // 60}m)..."
            ),
        )
        record_log(
            f"[{_ts()}] ▶ Stage 3/4: Waiting for application health checks on port {port}...",
            force_flush=True,
        )

        wait_for_container_health(
            docker_client=docker_client,
            container_id=started_container_id,
            max_wait=settings.CONTAINER_BOOT_TIMEOUT_SECONDS,
        )
        record_log(f"[{_ts()}] ✓ Health checks passed!", force_flush=True)

        # 4. Zero-downtime Traefik cutover & Postgres state promotion
        record_log(
            f"[{_ts()}] ▶ Stage 4/4: Performing atomic zero-downtime traffic cutover...",
            force_flush=True,
        )
        promote_deployment_and_cutover(
            docker_client=docker_client,
            redis_client=redis_client,
            project_id=project_id,
            deployment_id=deployment_id,
            container_id=started_container_id,
            container_name=container_name,
            port=port,
            image_tag=image_tag,
        )
        cutover_completed = True
        record_log(
            f"[{_ts()}] ✓ Deployment is LIVE and serving traffic.",
            force_flush=True,
        )
        logger.info("Deployment %s is now LIVE on project %s", deployment_id, project_id)

    except Exception as error:
        logger.exception("Deployment %s failed: %s", deployment_id, error)
        clean_err = sanitize_public_message(str(error))
        record_log(f"[{_ts()}] ✖ Deployment failed: {clean_err}", force_flush=True)

        if not cutover_completed:
            docker_engine.cleanup_deployment_resources(
                docker_client=docker_client,
                container_id_or_name=started_container_id,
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
    finally:
        if accumulated_logs:
            save_deployment_build_logs(deployment_id, "\n".join(accumulated_logs))
        if build_dir is not None and build_dir.exists():
            shutil.rmtree(build_dir, onexc=docker_engine.handle_remove_error)


def run_worker() -> None:
    logger.info(
        "Mini-PaaS unified worker started (health-check timeout=%ss)",
        settings.CONTAINER_BOOT_TIMEOUT_SECONDS,
    )
    redis_client = get_redis()
    docker_client = get_docker()

    while True:
        try:
            result = redis_client.brpop(build_queue_key(), timeout=5)
        except Exception as err:
            logger.warning("Redis poll error: %s", err)
            continue

        if result is None:
            continue

        _, raw_job = result
        try:
            job = json.loads(raw_job)
        except json.JSONDecodeError as err:
            logger.error("Discarding malformed build job payload: %s", err)
            continue

        logger.info(
            "Processing deployment job %s for project %s",
            job.get("id"),
            job.get("project_id"),
        )
        process_deployment_job(job, docker_client, redis_client)


if __name__ == "__main__":
    run_worker()
