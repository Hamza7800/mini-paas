import argparse
import json
import subprocess
import shutil
import os
import stat
from pathlib import Path
# Docker
import docker
from docker.errors import NotFound, DockerException


def node_dockerfile(build_dir: Path):
    print(build_dir)
    pkg = json.loads((build_dir / 'package.json').read_text())
    scripts = dict(pkg.get("scripts", {}))
    # is_build_start = [k for k, v in scripts.items() if k == "build" or k == "start"]
    # print(is_build_start)
    node_version = "24.13.0-slim"
    docker_file = build_dir / "Dockerfile"
    port = 3000
    docker_file.write_text(
        f"""
FROM node:{node_version} AS dependencies
WORKDIR /app
COPY package.json package-lock.json* yarn.lock* pnpm-lock.yaml* pnpm-workspace.yaml* .npmrc* ./
RUN if [ -f package.json ]; then \\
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
COPY --from=dependencies /app/node_modules ./node_modules
COPY . .
            
ENV NODE_ENV=production
RUN if [ -f package-lock.json ]; then \\
      npm run build; \\
    elif [ -f yarn.lock ]; then \\
      corepack enable yarn && yarn build; \\
    elif [ -f pnpm-lock.yaml ]; then \\
      corepack enable pnpm && pnpm build; \\
    else \\
      echo "No lockfile found." && exit 1; \\
    fi
            
FROM node:{node_version} AS runner
WORKDIR /app
ENV NODE_ENV=production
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
        return node_dockerfile(build_dir)

    elif stack == "python":
        print("Preparing Python dockerfile")
        return python_dockerfile(build_dir)

    else:
        return True


def build_and_run(build_dir: Path, repo_name: str, port: int):
    try:
        client = docker.from_env()
        image_tag = f"minipaas-img-{repo_name.lower()}:latest"
        logs = client.api.build(path=str(build_dir), tag=image_tag, rm=True, decode=True)
        for chunk in logs:
            if "stream" in chunk:
                print(chunk['stream'], end="")
            elif "error" in chunk:
                raise RuntimeError(chunk["error"])
        container_name = f"minipaas-app-{repo_name}"
        try:
            old = client.containers.get(container_name)
            old.remove(force=True)
        except NotFound as nf:
            print("Container not found", nf)
        container = client.containers.run(image_tag, name=container_name, detach=True, ports={f"{port}/tcp": None})
        container.reload()
        host_port = container.ports[f"{port}/tcp"][0]["HostPort"]
        print(f"App live at http://localhost:{host_port}")

    except DockerException as e:
        print("Error", e)


def inspect_repo(build_dir: Path) -> str:
    if (build_dir / "Dockerfile").exists():
        print("Project has Dockerfile")
        return "dockerfile"
    else:
        if (build_dir / "package.json").exists():
            print("Valid Node JS Project")
            return "node"
        elif (build_dir / "requirements.txt").exists():
            return "python"
        else:
            print("Project Not Supported")
            raise ValueError("Unsupported project stack")


def parse_args():
    parser = argparse.ArgumentParser("Add a Github URL you wish to build with mini-paas")

    parser.add_argument("repo_url")
    parser.add_argument("--port", type=int, default=None)

    args = parser.parse_args()
    return args


def handle_remove_error(func, path, exc):
    os.chmod(path, stat.S_IWRITE)
    func(path)


def clone_repo(repo_url):
    repo_url = repo_url.rstrip("/")
    if not repo_url.startswith("https://github.com/"):
        print("INVALID GIT REPO/URL")
        raise ValueError("Invalid Git Url")
    else:
        repo_name = repo_url.split("/")[-1].removesuffix(".git").lower()
        print("Repo URL :->", repo_url)
        print("Repo Name:->", repo_name)

        folder = Path(f"builds/{repo_name}")
        if folder.exists():
            print(f"Folder {repo_name} already exists")
            shutil.rmtree(folder, onexc=handle_remove_error)
            if not folder.exists():
                print("Folder successfully deleted")
            else:
                print("Failed to delete folder")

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
                return_code = process.wait()
                if return_code != 0:
                    print("Unable to Clone Repo")
                    print(f"Process failed with exit code {return_code}")
                    return None
                stack = inspect_repo(build_dir)
            return build_dir, stack, repo_name
        except subprocess.TimeoutExpired:
            print("Command Timeout")


def main():
    args = parse_args()
    build_dir, stack, repo_name = clone_repo(args.repo_url)
    print("Build Dir ", build_dir)
    print("Stack ", stack)
    is_created = prepare_dockerfile(build_dir, stack)
    if is_created:
        print("Dockerfile created and added to", build_dir)
        build_and_run(build_dir, repo_name, args.port)
    else:
        print("Unable to create Dockerfile")


if __name__ == '__main__':
    main()
