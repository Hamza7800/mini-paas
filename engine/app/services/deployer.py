import json
import os
import subprocess
import uuid
import re
from collections import deque

import docker
import redis

from pathlib import Path
from datetime import datetime, timezone

from docker.errors import NotFound
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.redis_keys import build_queue_key
from app.db.session import SessionLocal
from app.models.project import Project
from app.models.deployments import Deployment, DeploymentStatus
from app.schemas.project import ProjectCreateRequest


def add_to_queue(project_id: str, dep_id: str, repo_url: str, dep_status: str, r: redis.Redis):
    dep_payload = {
        "id": str(dep_id),
        "project_id": str(project_id),
        # "name": new_project.name,
        "repo_url": repo_url,
        "port": str(3000),
        "status": dep_status,
    }

    # r.hset(f"minipass:deploy:{dep_payload['id']}", mapping=dep_payload)
    r.lpush(build_queue_key(), json.dumps(dep_payload))


def create_deployment(project_id: uuid.UUID, repo_url: str, db: Session, r: redis.Redis):
    new_deployment = Deployment(
        project_id=project_id, status=DeploymentStatus.QUEUED
    )
    db.add(new_deployment)
    db.commit()
    db.refresh(new_deployment)

    add_to_queue(project_id=str(project_id),
                 repo_url=repo_url,
                 dep_id=str(new_deployment.id),
                 dep_status=str(new_deployment.status),
                 r=r
                 )

    return {
        "id": new_deployment.id,
        "status": DeploymentStatus.QUEUED.value
    }


def create_project_and_deploy(
        payload: ProjectCreateRequest, user_id: str, db: Session, r: redis.Redis
) -> dict:
    new_project = Project(
        user_id=user_id,
        name=payload.name,
        repo_url=str(payload.repoUrl),
        internal_port=payload.internalPort,
    )
    db.add(new_project)

    db.flush()

    deployment = create_deployment(new_project.id, new_project.repo_url, db, r)

    return {
        "id": str(deployment['id']),
        "project_id": str(new_project.id),
        "name": new_project.name,
        "repo_url": new_project.repo_url,
        "port": new_project.internal_port,
        "status": deployment['status'],
    }


def list_projects(user_id: str, db: Session) -> list[dict]:
    stmt = (
        select(Project)
        .where(Project.user_id == user_id)
        .options(selectinload(Project.deployments))
        .order_by(Project.created_at.desc())
    )

    user_projects = db.scalars(stmt).all()
    results = []

    for proj in user_projects:
        latest_dep = (
            max(proj.deployments, key=lambda d: d.created_at)
            if proj.deployments
            else None
        )
        results.append(
            {
                "id": str(proj.id),
                "name": proj.name,
                "repoUrl": proj.repo_url,
                "internalPort": proj.internal_port,
                "subdomain": proj.subdomain,
                "createdAt": proj.created_at,
                "deploymentId": str(latest_dep.id) if latest_dep else None,
                "status": (
                    latest_dep.status.value
                    if latest_dep and latest_dep.status
                    else None
                ),
                "hostPort": latest_dep.host_port if latest_dep else None,
            }
        )

    return results


def list_project_deployments(
        project_id: uuid.UUID, user_id: str, db: Session
) -> list[dict]:
    stmt = select(Project).where(Project.id == project_id, Project.user_id == user_id)
    project = db.scalar(stmt)
    if not project:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Project not found"
        )
    dep_stmt = (
        select(Deployment)
        .where(Deployment.project_id == project.id)
        .order_by(Deployment.created_at.desc())
    )
    deployments_list = db.scalars(dep_stmt).all()

    return [
        {
            "id": str(dep.id),
            "projectId": str(dep.project_id),
            "status": dep.status.value if dep.status else None,
            "containerName": dep.container_name,
            "hostPort": dep.host_port,
            "createdAt": dep.created_at,
            "updatedAt": dep.updated_at,
        }
        for dep in deployments_list
    ]


def update_deployment(
        deployment_id: uuid.UUID,
        status: DeploymentStatus,
        user_id: str | None,
        container_name: str | None = None,
        container_id: str | None = None,
        host_port: int | None = None,
) -> Deployment | None:
    dep_uuid = (
        deployment_id
        if isinstance(deployment_id, uuid.UUID)
        else uuid.UUID(deployment_id)
    )

    with SessionLocal() as db:
        stmt = select(Deployment).where(Deployment.id == dep_uuid)

        if user_id is not None:
            stmt = stmt.join(Project).where(Project.user_id == user_id)

        deployment = db.scalar(stmt)
        if not deployment:
            return None

        deployment.status = status
        deployment.updated_at = datetime.now(timezone.utc)

        if container_name is not None:
            deployment.container_name = container_name
        if container_id is not None:
            deployment.container_id = container_id
        if host_port is not None:
            deployment.host_port = host_port

        db.commit()
        db.refresh(deployment)

    #     OPTIONAL
    # redis_updates = {"status": status.value}
    # if container_name is not None:
    #     redis_updates["container_name"] = container_name
    # if host_port is not None:
    #     redis_updates["host_port"] = str(host_port)
    #
    # redis_client.hset(f"minipaas:deploy:{dep_uuid}", mapping=redis_updates)

    return deployment


def sanitize_docker_name(name: str):
    cleaned = name.strip().lower()
    cleaned = re.sub(r"[^a-z0-9._-]+", "-", cleaned)
    return cleaned.strip(".-") or "app"


def build_health_check(port: int):
    cmd = (
        f"nc -z localhost {port} || "
        f"wget -q --spider http://localhost:{port} || "
        f"curl -sf http://localhost:{port} || "
        f"node -e \"require('net').connect({port}, 'localhost').on('connect', () => process.exit(0)).on('error', () => process.exit(1))\" || "
        f"exit 1"
    )
    return {
        "test": ["CMD-SHELL", cmd],
        "interval": 5_000_000_000,  # Check every 5s (saves CPU/RAM while booting)
        "timeout": 5_000_000_000,  # 5s timeout per check
        "retries": 12,  # 12 * 5s = 60s of retries AFTER start_period
        "start_period": 180_000_000_000,  # 3-minute grace period (failures here don't mark it unhealthy)
    }


def build_and_run(build_dir: Path,
                  repo_name: str,
                  deployment_id: str,
                  project_id: str,
                  docker_client: docker.DockerClient,
                  port: int | None,
                  on_log=None
                  ):
    deployment_short_id = deployment_id.replace("-", "")[:12]
    cleaned_name = sanitize_docker_name(repo_name)
    image_tag = f"minipaas-img-{cleaned_name}:{deployment_short_id}"
    container_name = f"minipaas-app-{cleaned_name}-{deployment_short_id}"
    network_name = f"minipaas-deploy-{deployment_short_id}"

    cmd = [
        "docker", "buildx", "build",
        "--load",
        "--progress=plain",
        "--no-cache",
        "--memory=2g",
        "--cpu-shares=512",
        "-t", image_tag,
        "."
    ]

    recent_logs = deque(maxlen=25)
    with subprocess.Popen(
            cmd,
            cwd=str(build_dir),
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            bufsize=1,
            env={**os.environ, "DOCKER_BUILDKIT": "1"},
    ) as process:
        assert process.stdout is not None
        for line in process.stdout:
            recent_logs.append(line)
            if on_log:
                on_log(line)
            else:
                print(line, end="")
        return_code = process.wait(timeout=600)
        if return_code != 0:
            error_tail = "".join(recent_logs)
            raise RuntimeError(f"Docker build failed (exit {return_code}):\n{error_tail}")

    # logs = docker_client.api.build(
    #     path=str(build_dir),
    #     tag=image_tag,
    #     rm=True,
    #     forcerm=True,
    #     nocache=True,
    #     decode=True,
    #     pull=True,
    #     timeout=600,
    #     container_limits={
    #         "memory": 2 * 1024 * 1024 * 1024,
    #         "memswap": 2 * 1024 * 1024 * 1024,
    #         "cpushares": 512,
    #         # "cpuperiod": 100000,
    #         # "cpuquota": 100000
    #     }
    # )
    # for chunk in logs:
    #     if "stream" in chunk:
    #         if on_log:
    #             on_log(chunk["stream"])
    #             # print(chunk['stream'], end="")
    #         else:
    #             print(chunk["stream"], end="")
    #     elif "error" in chunk:
    #         raise RuntimeError(chunk["error"])
    # container_name = f"minipaas-app-{repo_name}"
    # try:
    #     old = docker_client.containers.get(container_name)
    #     old.remove(force=True)
    # except NotFound:
    #     pass

    try:
        network = docker_client.networks.get(network_name)
    except NotFound:
        network = docker_client.networks.create(
            name=network_name,
            driver="bridge",
        )

    container = docker_client.containers.run(
        image_tag,
        name=container_name,
        detach=True,
        runtime="runsc",

        network=network_name,

        # ports={f"{port}/tcp": None},
        # Resource Control
        mem_limit="512m",
        memswap_limit="512m",
        nano_cpus=500_000_000,
        pids_limit=100,

        # Security Control
        cap_drop=["ALL"],
        security_opt=["no-new-privileges:true"],
        privileged=False,

        # # Filesystem
        # read_only=True,
        # tmpfs={
        #     "/tmp": "rw,noexec,nosuid,size=64m"
        # },

        # Process management
        # init=True,
        labels={
            "io.minipaas.project_id": project_id,
            "io.minipaas.deployment_id": deployment_id,
        },

        healthcheck=build_health_check(port or 3000)
    )

    traefik = docker_client.containers.get("minipaas-traefik")
    traefik.reload()

    if network_name not in traefik.attrs["NetworkSettings"]["Networks"]:
        network.connect(traefik)

    container.reload()
    # host_port = container.ports[f"3000/tcp"][0]["HostPort"]
    # print(f"App live at http://localhost:{host_port}")
    # print("\n\n\n")
    # print("Docker Container")
    # print(container)
    return {
        "container_name": str(container_name),
        "image_tag": str(image_tag),
        "host_port": int(port) if port is not None else None,
        "container_id": str(container.id),
        "container_short_id": str(container.short_id),
        "status": str(container.status),
        "url": f"http://{container_name}:{port}",
    }

# def parse_args():
#     parser = argparse.ArgumentParser("Add a Github URL you wish to build with mini-paas")
#
#     parser.add_argument("repo_url")
#     parser.add_argument("--port", type=int, default=None)
#
#     args = parser.parse_args()
#     return args

# def main():
#     args = parse_args()
#     build_dir, stack, repo_name = docker_engine.clone_repo(args.repo_url)
#     print("Build Dir ", build_dir)
#     print("Stack ", stack)
#     is_created = docker_engine.prepare_dockerfile(build_dir, stack)
#     if is_created:
#         print("Dockerfile created and added to", build_dir)
#         build_and_run(build_dir, repo_name, args.port)
#     else:
#         print("Unable to create Dockerfile")

#
# if __name__ == '__main__':
#     main()
