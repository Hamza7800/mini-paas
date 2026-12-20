from collections.abc import Callable
import json
import logging
import os
from pathlib import Path
import shutil
import stat
import subprocess

import docker
from docker.errors import APIError, NotFound

from app.core.config import settings

logger = logging.getLogger(__name__)


class InvalidRepoURLError(Exception):
    pass


class GitCloneError(Exception):
    pass


class UnsupportedStackError(Exception):
    pass


class DockerfileGenerationError(Exception):
    pass


def normalize_port(port: int | str | None) -> int:
    if port is None or port == "":
        return 3000
    parsed = int(port)
    return parsed if parsed > 0 else 3000


def get_base_domain() -> str:
    domain = (settings.BASE_DOMAIN or "localhost").strip()
    return domain or "localhost"


def build_project_subdomain(project_id: str) -> str:
    return f"{project_id}.{get_base_domain()}"


def traefik_dynamic_dir() -> Path:
    route_dir = Path(__file__).resolve().parent / "traefik" / "dynamic"
    route_dir.mkdir(parents=True, exist_ok=True)
    return route_dir


def node_dockerfile(build_dir: Path, port: int = 3000) -> bool:
    normalized_port = normalize_port(port)
    pkg = json.loads((build_dir / "package.json").read_text(encoding="utf-8"))
    scripts = dict(pkg.get("scripts", {}))
    has_build = "build" in scripts

    docker_file = build_dir / "Dockerfile"
    has_npm_lock = (build_dir / "package-lock.json").exists()
    install_cmd = (
        "RUN npm ci --no-audit --no-fund"
        if has_npm_lock
        else "RUN npm install --no-audit --no-fund"
    )
    build_cmd = "RUN npm run build" if has_build else ""

    lines = [
        "FROM node:26-alpine AS dependencies",
        "WORKDIR /app",
        "COPY package.json yarn.lock* package-lock.json* pnpm-lock.yaml* pnpm-workspace.yaml* .npmrc* ./",
        install_cmd,
        "COPY . .",
    ]
    if build_cmd:
        lines.append(build_cmd)

    lines.extend(
        [
            "",
            "FROM node:26-alpine AS runner",
            "WORKDIR /app",
            "ENV NODE_ENV=production",
            f"ENV PORT={normalized_port}",
            "ENV HOST=0.0.0.0",
            "COPY --from=dependencies --chown=node:node /app .",
            "USER node",
            f"EXPOSE {normalized_port}",
            'CMD ["npm", "start"]',
        ]
    )

    docker_file.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return docker_file.exists()


def python_dockerfile(build_dir: Path) -> bool:
    return False


def prepare_dockerfile(build_dir: Path, stack: str, port: int | str | None = 3000) -> bool:
    normalized_port = normalize_port(port)
    if stack == "node":
        logger.info("Preparing Node Dockerfile for %s", build_dir)
        created = node_dockerfile(build_dir, port=normalized_port)
    elif stack == "python":
        logger.info("Preparing Python Dockerfile for %s", build_dir)
        created = python_dockerfile(build_dir)
    elif stack == "dockerfile":
        return True
    else:
        raise UnsupportedStackError(f"Unknown stack: {stack}")

    if not created:
        raise DockerfileGenerationError(f"Failed to generate Dockerfile for {stack} stack.")
    return True


def inspect_repo(build_dir: Path) -> str:
    if (build_dir / "Dockerfile").exists():
        return "dockerfile"
    if (build_dir / "package.json").exists():
        return "node"
    if (build_dir / "requirements.txt").exists():
        return "python"
    raise UnsupportedStackError(
        "Unsupported project stack: no Dockerfile, package.json, or requirements.txt found."
    )


def handle_remove_error(func: Callable[[str], object], path: str, exc: BaseException) -> None:
    os.chmod(path, stat.S_IWRITE)
    func(path)


def clone_repo(
    repo_url: str,
    deployment_id: str,
    on_log: Callable[[str], None] | None = None,
) -> tuple[Path, str, str]:
    cleaned_url = repo_url.strip().rstrip("/")
    if not cleaned_url.startswith("https://github.com/"):
        raise InvalidRepoURLError("Repository URL must start with https://github.com/")

    repo_name = cleaned_url.split("/")[-1].removesuffix(".git").lower()
    folder = Path("builds") / f"{repo_name}-{deployment_id}"
    if folder.exists():
        shutil.rmtree(folder, onexc=handle_remove_error)
        if folder.exists():
            raise GitCloneError(f"Failed to clean existing build folder: {repo_name}")

    build_dir = folder.resolve()
    build_dir.parent.mkdir(parents=True, exist_ok=True)
    try:
        with subprocess.Popen(
            ["git", "clone", "--depth", "1", cleaned_url, str(build_dir)],
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            bufsize=1,
        ) as process:
            assert process.stdout is not None
            for line in process.stdout:
                if on_log:
                    on_log(line)
                else:
                    print(line, end="")
            return_code = process.wait(timeout=180)
            if return_code != 0:
                raise GitCloneError(
                    f"Git clone failed with exit code {return_code}. Check if the repo exists and is public."
                )

        stack = inspect_repo(build_dir)
        return build_dir, stack, repo_name
    except subprocess.TimeoutExpired as err:
        raise GitCloneError("Git clone timed out after 180 seconds.") from err


def write_traefik_route(project_id: str, container_name: str, port: int | str | None) -> Path:
    normalized_port = normalize_port(port)
    host = build_project_subdomain(project_id)
    route_dir = traefik_dynamic_dir()

    final_path = route_dir / f"{project_id}.yml"
    temp_path = route_dir / f".{project_id}.yml.tmp"

    yaml_lines = [
        "http:",
        "  routers:",
        f"    {project_id}:",
        f'      rule: "Host(`{host}`)"',
        "      entryPoints:",
        "        - web",
        f"      service: {project_id}",
        "  services:",
        f"    {project_id}:",
        "      loadBalancer:",
        "        servers:",
        f'          - url: "http://{container_name}:{normalized_port}"',
    ]
    yaml_content = "\n".join(yaml_lines) + "\n"

    try:
        temp_path.write_text(yaml_content, encoding="utf-8")
        os.replace(temp_path, final_path)
        logger.info("Atomically wrote Traefik route %s -> %s:%s", final_path, container_name, normalized_port)
        return final_path
    except Exception:
        if temp_path.exists():
            temp_path.unlink(missing_ok=True)
        raise


def remove_traefik_route(project_id: str) -> bool:
    route_dir = traefik_dynamic_dir()
    final_path = route_dir / f"{project_id}.yml"
    temp_path = route_dir / f".{project_id}.yml.tmp"
    existed = final_path.exists()
    final_path.unlink(missing_ok=True)
    temp_path.unlink(missing_ok=True)
    return existed


def connect_traefik_to_network(docker_client: docker.DockerClient, network_name: str) -> None:
    traefik = docker_client.containers.get("minipaas-traefik")
    traefik.reload()
    attached_networks = traefik.attrs.get("NetworkSettings", {}).get("Networks", {})
    if network_name in attached_networks:
        return

    network = docker_client.networks.get(network_name)
    try:
        network.connect(traefik)
    except APIError as err:
        if "already exists" not in str(err).lower():
            raise


def sync_traefik_networks(docker_client: docker.DockerClient) -> int:
    """Re-attach minipaas-traefik to all running app deployment networks on startup."""
    traefik = docker_client.containers.get("minipaas-traefik")
    traefik.reload()
    traefik_networks = set(
        traefik.attrs.get("NetworkSettings", {}).get("Networks", {}).keys()
    )

    running_containers = docker_client.containers.list(
        filters={"status": "running", "label": "io.minipaas.project_id"}
    )

    connected_count = 0
    for container in running_containers:
        container_networks = (
            container.attrs.get("NetworkSettings", {}).get("Networks", {}).keys()
        )
        for net_name in container_networks:
            if not net_name.startswith("minipaas-deploy-") or net_name in traefik_networks:
                continue
            try:
                net = docker_client.networks.get(net_name)
                net.connect(traefik)
                traefik_networks.add(net_name)
                connected_count += 1
                logger.info("Re-attached minipaas-traefik to network %s", net_name)
            except APIError as err:
                if "already exists" not in str(err).lower():
                    logger.warning("Failed attaching Traefik to %s: %s", net_name, err)

    return connected_count


def retire_old_deployments(
    docker_client: docker.DockerClient,
    project_id: str,
    active_container_id: str,
) -> list[str]:
    """Disconnect Traefik from prior project containers and stop them (preserving containers on disk for rollback)."""
    running = docker_client.containers.list(
        filters={"label": f"io.minipaas.project_id={project_id}"}
    )
    try:
        traefik_container = docker_client.containers.get("minipaas-traefik")
    except NotFound:
        traefik_container = None

    retired_deployment_ids: list[str] = []

    for old_container in running:
        if old_container.id == active_container_id or old_container.short_id == active_container_id:
            continue

        old_networks = list(
            old_container.attrs.get("NetworkSettings", {}).get("Networks", {}).keys()
        )
        if traefik_container is not None:
            for net_name in old_networks:
                if net_name.startswith("minipaas-deploy-"):
                    try:
                        old_net = docker_client.networks.get(net_name)
                        old_net.disconnect(traefik_container)
                    except Exception:
                        pass

        try:
            old_container.stop(timeout=10)
        except APIError as err:
            logger.warning("Failed stopping old container %s: %s", old_container.id, err)

        dep_label = (old_container.labels or {}).get("io.minipaas.deployment_id")
        if dep_label:
            retired_deployment_ids.append(dep_label)

    return retired_deployment_ids


def cleanup_deployment_resources(
    docker_client: docker.DockerClient,
    container_id_or_name: str | None = None,
    deployment_id: str | None = None,
    project_id: str | None = None,
    remove_route: bool = False,
    remove_image: bool = False,
) -> None:
    """Remove route file (when active), disconnect Traefik, force-remove container, and delete its isolated network."""
    if remove_route and project_id:
        remove_traefik_route(project_id)

    network_names: set[str] = set()
    if deployment_id:
        short_id = deployment_id.replace("-", "")[:12]
        network_names.add(f"minipaas-deploy-{short_id}")

    container = None
    image_id: str | None = None
    if container_id_or_name:
        try:
            container = docker_client.containers.get(container_id_or_name)
            container_nets = (
                container.attrs.get("NetworkSettings", {}).get("Networks", {}).keys()
            )
            for net_name in container_nets:
                if net_name.startswith("minipaas-deploy-"):
                    network_names.add(net_name)
            if remove_image and container.image:
                image_id = container.image.id
        except NotFound:
            container = None

    try:
        traefik = docker_client.containers.get("minipaas-traefik")
    except NotFound:
        traefik = None

    if traefik is not None:
        for net_name in network_names:
            try:
                net = docker_client.networks.get(net_name)
                net.disconnect(traefik)
            except Exception:
                pass

    if container is not None:
        try:
            container.remove(force=True)
        except NotFound:
            pass
        except APIError as err:
            logger.warning("Failed removing container %s: %s", container_id_or_name, err)

    if remove_image and image_id:
        try:
            docker_client.images.remove(image_id, force=True)
        except Exception:
            pass

    for net_name in network_names:
        try:
            net = docker_client.networks.get(net_name)
            net.remove()
        except NotFound:
            pass
        except APIError as err:
            logger.warning("Failed removing network %s: %s", net_name, err)
