import json

from app.api.deps import get_redis, get_docker
from app.clients import docker_engine
from app.services.deployer import build_and_run, update_deployment
from app.models.deployments import Deployment, DeploymentStatus
from app.services.events import publish_deployment_status

print("Worker Started")
# NEED TO FIX LOST OF BUGS SPECIALLY WITH KEYS
# ALSO lets come back to logs later
redis_client = get_redis()
docker_client = get_docker()
while True:
    result = redis_client.brpop(
        "minipaas:build_queue",
        timeout=5,
    )
    if result is None:
        continue
    queue_name, raw_job = result
    job = json.loads(raw_job)
    print(job)
    deployment_id = job["id"]
    project_id = job["project_id"]

    try:
        update_deployment(
            deployment_id=deployment_id,
            status=DeploymentStatus.CLONING,
            container_name=None,
            host_port=None,
            container_id=None,
            user_id=None,
        )
        publish_deployment_status(
            redis_client,
            deployment_id,
            DeploymentStatus.CLONING,
        )

        # redis_client.hset(
        #     f"minipaas:deploy:{deployment_id}", mapping={"status": "cloning"}
        # )
        build_dir, stack, repo_name = docker_engine.clone_repo(job["repo_url"], deployment_id)

        update_deployment(
            deployment_id=deployment_id,
            status=DeploymentStatus.BUILDING,
            container_name=None,
            host_port=None,
            container_id=None,
            user_id=None,
        )
        publish_deployment_status(
            redis_client,
            deployment_id,
            DeploymentStatus.BUILDING,
        )

        # redis_client.hset(
        #     f"minipaas:deploy:{deployment_id}", mapping={"status": "building"}
        # )

        docker_engine.prepare_dockerfile(build_dir, stack)


        def push_log(line: str):
            print(line)
            # r.lpush(f"minipaas:logs:{deployment_id}", line)


        container = build_and_run(
            build_dir=build_dir,
            repo_name=f"{repo_name}-{deployment_id[:8]}",
            deployment_id=deployment_id,
            project_id=project_id,
            docker_client=docker_client,
            port=job["port"],
            on_log=push_log,
        )

        print(container)
        update_deployment(
            deployment_id=deployment_id,
            status=DeploymentStatus.RUNNING,
            container_name=container["container_name"],
            host_port=int(container["host_port"]),
            container_id=container["container_id"],
            user_id=None,
        )

        publish_deployment_status(
            redis_client,
            deployment_id,
            DeploymentStatus.RUNNING,
        )

        docker_engine.write_traefik_route(
            project_id=project_id,
            container_name=container["container_name"],
            port=int(container["host_port"])
        )

        docker_engine.update_project_route(
            subdomain=f"{project_id}.localhost:80",
            active_deployment_id=deployment_id,
            project_id=project_id,
        )

        docker_engine.retire_old_deployments(
            docker_client=docker_client,
            project_id=project_id,
            active_container_id=container["container_id"]
        )

        # redis_client.hset(
        #     f"minipaas:deploy:{deployment_id}",
        #     mapping={"status": "running", "container": json.dumps(container)},
        # )
        docker_client.images.prune(filters={"dangling": True})
        docker_client.api.prune_builds(filters={"until": "24h"})

    except Exception as error:
        # redis_client.hset(
        #     f"minipaas:deploy:{deployment_id}", mapping={"status": "failed"}
        # )
        # r.hset(f"minipaas:logs:{deployment_id}", mapping={"error": str(error)})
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
