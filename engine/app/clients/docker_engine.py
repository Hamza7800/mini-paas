import json
import subprocess
import shutil
import os
import stat
from pathlib import Path

import docker
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.db.session import SessionLocal
from app.models import Deployment, Project


class InvalidRepoURLError(Exception):
    pass


class GitCloneError(Exception):
    pass


class UnsupportedStackError(Exception):
    pass


class DockerfileGenerationError(Exception):
    pass


def node_dockerfile(build_dir: Path):
    print(build_dir)
    pkg = json.loads((build_dir / 'package.json').read_text())
    scripts = dict(pkg.get("scripts", {}))
    has_build = "build" in scripts

    node_version = "26-alpine"
    docker_file = build_dir / "Dockerfile"
    port = 3000

    # if (build_dir / "pnpm-lock.yaml").exists():
    #     pm_spec = pkg.get("packageManager", "pnpm@latest")
    #     pnpm_pkg = pm_spec.split("+")[0] if pm_spec.startswith("pnpm@") else "pnpm@latest"
    #
    #     setup_pm = (
    #         f"RUN npm install -g {pnpm_pkg} && "
    #         "if [ -f /usr/local/lib/node_modules/@pnpm/linux-x64/pnpm ]; then "
    #         "ln -sf /usr/local/lib/node_modules/@pnpm/linux-x64/pnpm /usr/local/bin/pnpm; "
    #         "elif [ -f /usr/local/lib/node_modules/pnpm/bin/pnpm.cjs ]; then "
    #         "sed -i 's/\\r$//' /usr/local/lib/node_modules/pnpm/bin/pnpm.cjs; "
    #         "fi"
    #     )
    #     install_cmd = "ENV npm_config_node_linker=hoisted\nRUN pnpm install --frozen-lockfile"
    #     build_cmd = "RUN pnpm run build" if has_build else ""
    #     start_cmd = 'CMD ["npm", "start"]'

    # elif (build_dir / "yarn.lock").exists():
    #     setup_pm = "RUN npm install -g yarn"
    #     install_cmd = "RUN yarn install --frozen-lockfile --production=false"
    #     build_cmd = "RUN yarn build" if has_build else ""
    #     start_cmd = 'CMD ["yarn", "start"]'
    # elif (build_dir / "package-lock.json").exists():
    # setup_pm = ""
    # install_cmd = "RUN npm ci --no-audit --no-fund"
    # build_cmd = "RUN npm run build" if has_build else ""
    # start_cmd = 'CMD ["npm", "start"]'
    # else:
    #     raise ValueError("No lockfile found (package-lock.json, yarn.lock, or pnpm-lock.yaml)")

    #     docker_file.write_text(
    #         f"""
    # FROM node:{node_version} AS dependencies
    # WORKDIR /app
    # COPY package.json package-lock.json* yarn.lock* pnpm-lock.yaml* pnpm-workspace.yaml* .npmrc* ./
    # {setup_pm}
    # {install_cmd}
    #
    # FROM node:{node_version} AS builder
    # WORKDIR /app
    # {setup_pm}
    # COPY --from=dependencies /app ./
    # COPY . .
    # {build_cmd}
    #
    # FROM node:{node_version} AS runner
    # WORKDIR /app
    # ENV NODE_ENV=production
    # COPY --from=builder /app ./
    # EXPOSE {port}
    #
    # {start_cmd}
    # """.strip() + "\n",
    #         encoding="utf-8"
    #     )
    has_npm_lock = (build_dir / "package-lock.json").exists()
    install_cmd = "RUN npm ci --no-audit --no-fund" if has_npm_lock else "RUN npm install --no-audit --no-fund"
    build_cmd = "RUN npm run build" if has_build else ""

    docker_file.write_text(
        f"""
FROM node:26-alpine AS dependencies
WORKDIR /app
COPY package.json yarn.lock* package-lock.json* pnpn-lock.yaml* pnpm-workspace.yaml* .npmrc* ./

RUN npm ci --no-audit --no-fund

COPY . .

FROM node:26-alpine AS runner
WORKDIR /app
COPY --from=dependencies --chown=node:node /app .
USER node

EXPOSE 3000
CMD ["npm","start"]
""".strip() + "\n",
        encoding="utf-8"
    )

    #     docker_file.write_text(
    #         f"""
    # FROM node:{node_version}
    # WORKDIR /app
    # COPY package*.json ./
    # {install_cmd}
    # COPY . .
    # {build_cmd}
    # ENV NODE_ENV=production
    # ENV PORT={port}
    # ENV HOST=0.0.0.0
    # EXPOSE {port}
    # CMD ["npm", "start"]
    #     """.strip() + "\n",
    #         encoding="utf-8"
    #     )

    docker_file_created = docker_file.exists()
    if docker_file_created:
        return True
    else:
        return False


def python_dockerfile(build_dir: Path):
    return False


def prepare_dockerfile(build_dir, stack: str):
    if stack == "node":
        print("Preparing Node dockerfile")
        created = node_dockerfile(build_dir)
    elif stack == "python":
        print("Preparing Python dockerfile")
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
        print("Project has Dockerfile")
        return "dockerfile"
    if (build_dir / "package.json").exists():
        print("Valid Node JS Project")
        return "node"
    if (build_dir / "requirements.txt").exists():
        return "python"
    raise UnsupportedStackError("Unsupported project stack: no Dockerfile, package.json, or requirements.txt found.")


def handle_remove_error(func, path, exc):
    os.chmod(path, stat.S_IWRITE)
    func(path)


def clone_repo(repo_url: str, deployment_id: str):
    repo_url = repo_url.rstrip("/")
    if not repo_url.startswith("https://github.com/"):
        print("INVALID GIT REPO/URL")
        raise InvalidRepoURLError("Repository URL must start with https://github.com/ and end with .git")

    repo_name = repo_url.split("/")[-1].removesuffix(".git").lower()
    print("Repo URL :->", repo_url)
    print("Repo Name:->", repo_name)

    folder = Path(f"builds/{repo_name}-{deployment_id}")
    if folder.exists():
        print(f"Folder {repo_name} already exists")
        shutil.rmtree(folder, onexc=handle_remove_error)
        if folder.exists():
            raise GitCloneError(
                f"Failed to clean existing build folder: {repo_name}"
            )

    build_dir = folder.resolve()
    try:
        with subprocess.Popen(
                ["git", "clone", "--depth", "1", repo_url, str(build_dir)],
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                bufsize=1
        ) as process:
            for line in process.stdout:
                print(line, end="")
            return_code = process.wait(timeout=60)
            if return_code != 0:
                raise GitCloneError(
                    f"Git clone failed with exit code {return_code}. Check if the repo exists and is public.")

        stack = inspect_repo(build_dir)
        return build_dir, stack, repo_name
    except subprocess.TimeoutExpired:
        print("Command Timeout")
        raise GitCloneError("Git clone timed out after 60 seconds.")


def write_traefik_route(project_id: str, container_name: str, port: int):
    try:
        route_dir = Path(__file__).resolve().parent / "traefik" / "dynamic"
        route_dir.mkdir(parents=True, exist_ok=True)

        final_path = route_dir / f"{project_id}.yml"
        temp_path = route_dir / f".{project_id}.yml.temp"
        # file_path = Path(f"traefik/dynamic/{project_id}.yml")
        # file_path.parent.mkdir(parents=True, exist_ok=True)
        # file_path.touch(exist_ok=True)
        print(F"traefik Dir: {route_dir}")
        # traefik_route_file = traefik_dir / f"{project_id}.yml"

        yaml_content = (
            f""" 
http:
  routers: 
    {project_id}:
      rule: "Host(`{project_id}.localhost`)"
      entryPoints:
            - web
      service: {project_id}
  services:
    {project_id}:
      loadBalancer:
        servers:
            - url: "http://{container_name}:{port}"
                """
        )
        temp_path.write_text(yaml_content, encoding="utf-8")
        os.replace(temp_path, final_path)
        print(f"Route Created")
    except FileNotFoundError as err:
        print(err)
        return None


def remove_traefik_route():
    pass


def update_project_route(subdomain: str, project_id: str, active_deployment_id):
    with SessionLocal() as db:
        stmt = select(Project).where(Project.id == project_id)
        project = db.scalar(stmt)

        project.subdomain = subdomain
        project.active_deployment_id = active_deployment_id

        db.commit()
        db.refresh(project)

        return project


def retire_old_deployments(
        docker_client: docker.DockerClient,
        project_id: str,
        active_container_id: str,
):
    running = docker_client.containers.list(
        filters={"label": f"io.minipaas.project_id={project_id}"}
    )
    traefik_container = docker_client.containers.get("minipaas-traefik")
    for old_container in running:
        if old_container.id == active_container_id or old_container.short_id == active_container_id:
            continue

        old_networks = list(
            old_container.attrs.get("NetworkSettings", {}).get("Networks", {}).keys()
        )
        for net_name in old_networks:
            if net_name.startswith("minipaas-deploy-"):
                try:
                    old_net = docker_client.networks.get(net_name)
                    old_net.disconnect(traefik_container)
                except Exception:
                    pass

        old_container.stop()
