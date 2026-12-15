import json
import subprocess
import shutil
import os
import stat
from pathlib import Path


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

    node_version = "24.13.0-slim"
    docker_file = build_dir / "Dockerfile"
    port = 3000

    build_step = ""
    if has_build:
        build_step = """
RUN if [ -f package-lock.json ]; then \\
      npm run build; \\
    elif [ -f yarn.lock ]; then \\
      corepack enable yarn && yarn build; \\
    elif [ -f pnpm-lock.yaml ]; then \\
      corepack enable pnpm && pnpm build; \\
    else \\
      echo "No lockfile found." && exit 1; \\
    fi
"""

    docker_file.write_text(
        f"""
FROM node:{node_version} AS dependencies
WORKDIR /app
COPY package.json package-lock.json* yarn.lock* pnpm-lock.yaml* pnpm-workspace.yaml* .npmrc* ./
RUN node -e "const fs=require('fs'); const p=JSON.parse(fs.readFileSync('package.json')); delete p.packageManager; delete p.devEngines; fs.writeFileSync('package.json', JSON.stringify(p, null, 2));"

RUN if [ -f package-lock.json ]; then \\
      npm ci --no-audit --no-fund; \\
    elif [ -f yarn.lock ]; then \\
      corepack enable yarn && yarn install --frozen-lockfile --production=false; \\
    elif [ -f pnpm-lock.yaml ]; then \\
      corepack enable pnpm && pnpm install --frozen-lockfile; \\
    else \\
      echo "No lockfile found." && exit 1; \\
    fi
    
FROM node:{node_version} as builder
WORKDIR /app
COPY --from=dependencies /app ./
COPY . .

ENV NODE_ENV=production
{build_step}

FROM node:{node_version} AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV npm_config_dev_engines=ignore
COPY --from=builder /app .
EXPOSE {port}

CMD ["npm", "start"]
""".strip(),
        encoding="utf-8"
    )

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
        file_path = Path(f"traefik/dynamic/{project_id}.yml")
        file_path.parent.mkdir(parents=True, exist_ok=True)
        file_path.touch(exist_ok=True)
        print(F"traefik Dir: {file_path}")
        # TODO will add route file first to a temp folder and then swap it with the real file
        # traefik_route_file = traefik_dir / f"{project_id}.yml"
        file_path.write_text(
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
        print(F"Route Created")
    except FileNotFoundError as err:
        print(err)
        pass


def remove_traefik_route():
    pass
