import argparse
import json
import subprocess
import shutil
import os
import stat
from pathlib import Path


def node_dockerfile(build_dir: Path):
    print(build_dir)
    pkg = json.loads((build_dir / 'package.json').read_text())
    scripts = dict(pkg.get("scripts", {}))
    is_build_start = [k for k, v in scripts.items() if k == "build" or k == "start"]
    print(is_build_start)
    node_version = "24.13.0-slim"
    docker_file = build_dir / "Dockerfile"
    port = 3000
    docker_file.write_text(
        f"""
            FROM node:{node_version} AS dependencies
            WORKDIR /app
            COPY package.json package-lock.json* yarn.lock* pnpm-lock.yaml* pnpm-workspace.yaml* .npmrc* ./
            RUN --mount=type=cache,target=/root/.npm \\
                --mount=type=cache,target=/usr/local/share/.cache/yarn \\
                --mount=type=cache,target=/root/.local/share/pnpm/store \\
              if [ -f package.json ]; then \\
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
            COPY --from=dependencies /app/node_modules ./node_moduels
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
            
            FROM node:{node_version} as runner
            WORKDIR /app
            ENV NODE_ENV=production
            COPY --from=builder . .
            EXPOSE {port}
            
            CMD ["npm", "start"]
        """,
        encoding="utf-8"
    )


def python_dockerfile(build_dir: Path):
    pass


def prepare_dockerfile(build_dir, stack: str):
    if stack == "dockerfile":
        node_dockerfile(build_dir)
    elif stack == "python":
        python_dockerfile(build_dir)
    else:
        return None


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
            return build_dir, stack
        except subprocess.TimeoutExpired:
            print("Command Timeout")


def main():
    args = parse_args()
    build_dir, stack = clone_repo(args.repo_url)
    print("Build Dir ", build_dir)
    print("Stack ", stack)
    print("Preparing dockerfile")
    prepare_dockerfile(build_dir, stack)


if __name__ == '__main__':
    main()
