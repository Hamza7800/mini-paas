from collections.abc import Callable
import json
import logging
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import tempfile

import docker
from docker.errors import APIError, NotFound

from app.core.config import settings

logger = logging.getLogger(__name__)

SUPPORTED_STACKS: dict[str, str] = {
    "nextjs": "Next.js",
    "react": "React",
    "nestjs": "NestJS",
    "node": "Node.js Server",
    "python": "Python",
}

_GITHUB_REPO_RE = re.compile(
    r"^https://github\.com/([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+?)(?:\.git)?/?$"
)


class InvalidRepoURLError(Exception):
    pass


class GitCloneError(Exception):
    pass


class UnsupportedStackError(Exception):
    pass


class DockerfileGenerationError(Exception):
    pass


def normalize_port(port: int | str | None, default: int = 3000) -> int:
    if port is None or port == "":
        return default
    parsed = int(port)
    return parsed if parsed > 0 else default


def normalize_stack(stack: str | None) -> str:
    cleaned = (stack or "node").strip().lower()
    if cleaned not in SUPPORTED_STACKS:
        raise UnsupportedStackError(
            f"Unsupported stack '{stack}'. Choose one of: {', '.join(SUPPORTED_STACKS.values())}."
        )
    return cleaned


def normalize_github_repo_url(repo_url: str) -> tuple[str, str]:
    cleaned = repo_url.strip().rstrip("/")
    match = _GITHUB_REPO_RE.match(cleaned)
    if not match:
        raise InvalidRepoURLError(
            "Please enter a valid public GitHub repository URL (e.g. https://github.com/username/repository)."
        )
    owner, repo = match.group(1), match.group(2)
    canonical_url = f"https://github.com/{owner}/{repo}.git"
    return canonical_url, repo.lower()


def get_base_domain() -> str:
    domain = (settings.BASE_DOMAIN or "localhost").strip()
    return domain or "localhost"


def build_project_subdomain(project_id: str) -> str:
    return f"{project_id}.{get_base_domain()}"


def traefik_dynamic_dir() -> Path:
    route_dir = Path(__file__).resolve().parent / "traefik" / "dynamic"
    route_dir.mkdir(parents=True, exist_ok=True)
    return route_dir


def _detect_js_flavors(
    root_files: set[str], pkg_json: dict | None
) -> tuple[bool, bool, bool, dict[str, str], dict[str, str]]:
    if not pkg_json:
        return False, False, False, {}, {}
    raw_deps = {
        **(pkg_json.get("dependencies") or {}),
        **(pkg_json.get("devDependencies") or {}),
    }
    deps = {str(k).lower(): str(v) for k, v in raw_deps.items()}
    raw_scripts = pkg_json.get("scripts") or {}
    scripts = {str(k): str(v) for k, v in raw_scripts.items()}

    has_next = "next" in deps or any(f.startswith("next.config.") for f in root_files)
    has_nest = (
        "@nestjs/core" in deps
        or "@nestjs/common" in deps
        or "nest-cli.json" in root_files
    )
    has_react = ("react" in deps or "react-dom" in deps) and not has_next
    return has_next, has_nest, has_react, deps, scripts


def validate_stack_manifest(
    all_paths: set[str],
    pkg_json: dict | None,
    selected_stack: str,
) -> None:
    stack_key = normalize_stack(selected_stack)
    stack_label = SUPPORTED_STACKS[stack_key]
    root_files = {p for p in all_paths if "/" not in p}
    prefix = (
        f"Unsupported project: please add a valid repository for the selected stack ({stack_label})."
    )

    has_next, has_nest, has_react, deps, scripts = _detect_js_flavors(
        root_files, pkg_json
    )

    python_markers = {
        "requirements.txt",
        "pyproject.toml",
        "Pipfile",
        "manage.py",
        "main.py",
        "app.py",
        "server.py",
        "wsgi.py",
        "asgi.py",
        "run.py",
    }
    has_python_files = bool(root_files & python_markers) or any(
        p.endswith(".py") for p in all_paths
    )

    if stack_key == "nextjs":
        if "package.json" not in root_files or pkg_json is None:
            hint = "Detected a Python project instead." if has_python_files else "No package.json found in repository root."
            raise UnsupportedStackError(f"{prefix} {hint}")
        if not has_next:
            if has_nest:
                raise UnsupportedStackError(f"{prefix} Detected a NestJS project instead.")
            if has_react:
                raise UnsupportedStackError(f"{prefix} Detected a React SPA instead of Next.js.")
            raise UnsupportedStackError(f"{prefix} 'next' dependency was not found in package.json.")
        return

    if stack_key == "nestjs":
        if "package.json" not in root_files or pkg_json is None:
            hint = "Detected a Python project instead." if has_python_files else "No package.json found in repository root."
            raise UnsupportedStackError(f"{prefix} {hint}")
        if not has_nest:
            if has_next:
                raise UnsupportedStackError(f"{prefix} Detected a Next.js project instead.")
            if has_react:
                raise UnsupportedStackError(f"{prefix} Detected a React SPA instead.")
            raise UnsupportedStackError(f"{prefix} '@nestjs/core' was not found in package.json.")
        return

    if stack_key == "react":
        if "package.json" not in root_files or pkg_json is None:
            hint = "Detected a Python project instead." if has_python_files else "No package.json found in repository root."
            raise UnsupportedStackError(f"{prefix} {hint}")
        if has_next:
            raise UnsupportedStackError(f"{prefix} Detected Next.js — please select the Next.js stack instead.")
        if has_nest:
            raise UnsupportedStackError(f"{prefix} Detected NestJS — please select the NestJS stack instead.")
        if not has_react:
            raise UnsupportedStackError(f"{prefix} 'react' dependency was not found in package.json.")
        if "build" not in scripts and "Dockerfile" not in root_files:
            raise UnsupportedStackError(f"{prefix} package.json is missing a 'build' script.")
        return

    if stack_key == "node":
        if "package.json" not in root_files or pkg_json is None:
            hint = "Detected a Python project instead." if has_python_files else "No package.json found in repository root."
            raise UnsupportedStackError(f"{prefix} {hint}")
        if has_next:
            raise UnsupportedStackError(f"{prefix} Detected Next.js — please select the Next.js stack instead.")
        if has_nest:
            raise UnsupportedStackError(f"{prefix} Detected NestJS — please select the NestJS stack instead.")

        server_libs = {"express", "fastify", "koa", "hono", "@hapi/hapi", "socket.io", "ws"}
        spa_bundlers = {"vite", "react-scripts", "@vitejs/plugin-react", "@vitejs/plugin-react-swc"}
        if has_react and (deps.keys() & spa_bundlers) and not (deps.keys() & server_libs):
            raise UnsupportedStackError(
                f"{prefix} Detected a frontend React app — please select the React stack instead."
            )

        node_entries = {
            "index.js",
            "server.js",
            "app.js",
            "main.js",
            "src/index.js",
            "src/server.js",
            "src/index.ts",
            "src/server.ts",
        }
        has_entry = (
            "start" in scripts
            or bool(pkg_json.get("main"))
            or "Dockerfile" in root_files
            or bool(all_paths & node_entries)
        )
        if not has_entry:
            raise UnsupportedStackError(
                f"{prefix} package.json must include a 'start' script or server entry file."
            )
        return

    if stack_key == "python":
        if not has_python_files:
            if "package.json" in root_files:
                raise UnsupportedStackError(
                    f"{prefix} Detected a JavaScript/TypeScript project instead."
                )
            raise UnsupportedStackError(
                f"{prefix} No Python files or dependencies found in repository root."
            )
        if not ({"requirements.txt", "pyproject.toml", "Dockerfile"} & root_files):
            raise UnsupportedStackError(
                f"{prefix} Repository must include a requirements.txt, pyproject.toml, or Dockerfile."
            )
        return


def validate_remote_repo_for_stack(repo_url: str, selected_stack: str) -> str:
    """
    Lightweight pre-flight check before creating a project:
    verifies the GitHub repo is public/reachable and matches the chosen stack.
    Returns the normalized GitHub clone URL.
    """
    stack_key = normalize_stack(selected_stack)
    canonical_url, _ = normalize_github_repo_url(repo_url)
    git_env = {
        **os.environ,
        "GIT_TERMINAL_PROMPT": "0",
        "GCM_INTERACTIVE": "never",
    }

    with tempfile.TemporaryDirectory(prefix="minipaas-verify-") as tmp_dir:
        try:
            clone_proc = subprocess.run(
                [
                    "git",
                    "clone",
                    "--depth",
                    "1",
                    "--filter=blob:none",
                    "--no-checkout",
                    canonical_url,
                    tmp_dir,
                ],
                capture_output=True,
                text=True,
                timeout=45,
                env=git_env,
            )
        except subprocess.TimeoutExpired as err:
            raise GitCloneError(
                "Timed out connecting to GitHub. Please verify the repository URL and try again."
            ) from err

        if clone_proc.returncode != 0:
            raise InvalidRepoURLError(
                "Repository could not be accessed. This is a portfolio project — please provide a valid public GitHub repository URL."
            )

        tree_proc = subprocess.run(
            ["git", "-C", tmp_dir, "ls-tree", "-r", "--name-only", "HEAD"],
            capture_output=True,
            text=True,
            timeout=15,
            env=git_env,
        )
        if tree_proc.returncode != 0:
            raise InvalidRepoURLError(
                "Repository appears to be empty. Please push your project code to GitHub first."
            )

        all_paths = {
            line.strip()
            for line in tree_proc.stdout.splitlines()
            if line.strip()
        }
        if not all_paths:
            raise InvalidRepoURLError(
                "Repository appears to be empty. Please push your project code to GitHub first."
            )

        pkg_json: dict | None = None
        if "package.json" in all_paths:
            pkg_proc = subprocess.run(
                ["git", "-C", tmp_dir, "show", "HEAD:package.json"],
                capture_output=True,
                text=True,
                timeout=15,
                env=git_env,
            )
            if pkg_proc.returncode == 0:
                try:
                    parsed = json.loads(pkg_proc.stdout)
                    if isinstance(parsed, dict):
                        pkg_json = parsed
                except json.JSONDecodeError as err:
                    raise UnsupportedStackError(
                        "Invalid package.json in repository root."
                    ) from err

        validate_stack_manifest(
            all_paths=all_paths,
            pkg_json=pkg_json,
            selected_stack=stack_key,
        )

    return canonical_url


def _npm_install_cmd(build_dir: Path) -> str:
    if (build_dir / "package-lock.json").exists():
        return "RUN npm ci --no-audit --no-fund || npm install --no-audit --no-fund"
    return "RUN npm install --no-audit --no-fund"


def nextjs_dockerfile(build_dir: Path, port: int = 3000) -> bool:
    normalized_port = normalize_port(port, default=3000)
    docker_file = build_dir / "Dockerfile"
    install_cmd = _npm_install_cmd(build_dir)

    lines = [
        "FROM node:26-alpine AS builder",
        "WORKDIR /app",
        "ENV NEXT_TELEMETRY_DISABLED=1",
        "COPY package.json package-lock.json* yarn.lock* pnpm-lock.yaml* .npmrc* ./",
        install_cmd,
        "COPY . .",
        "RUN npm run build",
        "RUN mkdir -p public && \\",
        "    if [ -d .next/standalone ]; then \\",
        "      mkdir -p .next/standalone/.next && \\",
        "      cp -r public .next/standalone/public && \\",
        "      if [ -d .next/static ]; then cp -r .next/static .next/standalone/.next/static; fi; \\",
        "    fi",
        "",
        "FROM node:26-alpine AS runner",
        "WORKDIR /app",
        "ENV NODE_ENV=production",
        "ENV NEXT_TELEMETRY_DISABLED=1",
        f"ENV PORT={normalized_port}",
        "ENV HOST=0.0.0.0",
        "ENV HOSTNAME=0.0.0.0",
        "COPY --from=builder --chown=node:node /app .",
        "USER node",
        f"EXPOSE {normalized_port}",
        'CMD ["sh", "-c", "if [ -f .next/standalone/server.js ]; then exec node .next/standalone/server.js; else exec npx next start -H 0.0.0.0 -p ${PORT}; fi"]',
    ]

    docker_file.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return docker_file.exists()


def react_dockerfile(build_dir: Path, port: int = 3000) -> bool:
    normalized_port = normalize_port(port, default=3000)
    docker_file = build_dir / "Dockerfile"
    install_cmd = _npm_install_cmd(build_dir)

    lines = [
        "FROM node:26-alpine AS builder",
        "WORKDIR /app",
        "COPY package.json package-lock.json* yarn.lock* pnpm-lock.yaml* .npmrc* ./",
        install_cmd,
        "COPY . .",
        "RUN npm run build",
        "RUN if [ -d dist ]; then cp -r dist /static_out; \\",
        "    elif [ -d build ]; then cp -r build /static_out; \\",
        "    elif [ -d out ]; then cp -r out /static_out; \\",
        '    else echo "React build did not output dist/, build/, or out/" >&2 && exit 1; fi',
        "",
        "FROM node:26-alpine AS runner",
        "WORKDIR /app",
        "ENV NODE_ENV=production",
        f"ENV PORT={normalized_port}",
        "RUN npm install -g serve@14 --no-audit --no-fund",
        "COPY --from=builder --chown=node:node /static_out /app/static_out",
        "USER node",
        f"EXPOSE {normalized_port}",
        'CMD ["sh", "-c", "exec serve -s /app/static_out -l tcp://0.0.0.0:${PORT}"]',
    ]

    docker_file.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return docker_file.exists()


def nestjs_dockerfile(build_dir: Path, port: int = 3000) -> bool:
    normalized_port = normalize_port(port, default=3000)
    pkg = json.loads((build_dir / "package.json").read_text(encoding="utf-8"))
    scripts = dict(pkg.get("scripts") or {})
    has_build = "build" in scripts
    has_start_prod = "start:prod" in scripts

    docker_file = build_dir / "Dockerfile"
    install_cmd = _npm_install_cmd(build_dir)
    build_cmd = "RUN npm run build" if has_build else "RUN npx nest build"
    start_cmd = (
        'CMD ["npm", "run", "start:prod"]'
        if has_start_prod
        else 'CMD ["sh", "-c", "if [ -f dist/main.js ]; then exec node dist/main.js; elif [ -f dist/src/main.js ]; then exec node dist/src/main.js; else exec npm start; fi"]'
    )

    lines = [
        "FROM node:26-alpine AS builder",
        "WORKDIR /app",
        "COPY package.json package-lock.json* yarn.lock* pnpm-lock.yaml* .npmrc* ./",
        install_cmd,
        "COPY . .",
        build_cmd,
        "",
        "FROM node:26-alpine AS runner",
        "WORKDIR /app",
        "ENV NODE_ENV=production",
        f"ENV PORT={normalized_port}",
        "ENV HOST=0.0.0.0",
        "COPY --from=builder --chown=node:node /app .",
        "USER node",
        f"EXPOSE {normalized_port}",
        start_cmd,
    ]

    docker_file.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return docker_file.exists()


def node_dockerfile(build_dir: Path, port: int = 3000) -> bool:
    normalized_port = normalize_port(port, default=3000)
    pkg = json.loads((build_dir / "package.json").read_text(encoding="utf-8"))
    scripts = dict(pkg.get("scripts") or {})
    has_build = "build" in scripts
    has_start = "start" in scripts
    main_entry = str(pkg.get("main") or "").strip()

    docker_file = build_dir / "Dockerfile"
    install_cmd = _npm_install_cmd(build_dir)

    if has_start:
        start_cmd = 'CMD ["npm", "start"]'
    elif main_entry:
        start_cmd = f'CMD ["node", "{main_entry}"]'
    else:
        start_cmd = (
            'CMD ["sh", "-c", "for f in server.js index.js app.js main.js dist/index.js dist/server.js src/index.js; '
            'do if [ -f \\"$f\\" ]; then exec node \\"$f\\"; fi; done; echo \\"No start script or entry file found\\" >&2; exit 1"]'
        )

    lines = [
        "FROM node:26-alpine AS dependencies",
        "WORKDIR /app",
        "COPY package.json package-lock.json* yarn.lock* pnpm-lock.yaml* pnpm-workspace.yaml* .npmrc* ./",
        install_cmd,
        "COPY . .",
    ]
    if has_build:
        lines.append("RUN npm run build")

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
            start_cmd,
        ]
    )

    docker_file.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return docker_file.exists()


def _detect_python_start_command(
    build_dir: Path, deps_text: str
) -> tuple[str, list[str]]:
    extra_pkgs: list[str] = []

    # 1. Explicit Procfile web process
    procfile = build_dir / "Procfile"
    if procfile.exists():
        for raw_line in procfile.read_text(encoding="utf-8", errors="ignore").splitlines():
            line = raw_line.strip()
            if line.startswith("web:"):
                web_cmd = line.removeprefix("web:").strip()
                if web_cmd:
                    return f"exec {web_cmd}", extra_pkgs

    # 2. Django (manage.py)
    if (build_dir / "manage.py").exists():
        wsgi_files = list(build_dir.glob("*/wsgi.py"))
        if wsgi_files:
            django_pkg = wsgi_files[0].parent.name
            if "gunicorn" not in deps_text:
                extra_pkgs.append("gunicorn")
            return (
                f"exec gunicorn {django_pkg}.wsgi:application --bind 0.0.0.0:${{PORT}}",
                extra_pkgs,
            )
        return "exec python manage.py runserver 0.0.0.0:${PORT}", extra_pkgs

    candidate_files: list[tuple[Path, str]] = [
        (build_dir / "main.py", "main"),
        (build_dir / "app.py", "app"),
        (build_dir / "server.py", "server"),
        (build_dir / "api.py", "api"),
        (build_dir / "run.py", "run"),
        (build_dir / "wsgi.py", "wsgi"),
        (build_dir / "asgi.py", "asgi"),
        (build_dir / "app" / "main.py", "app.main"),
        (build_dir / "src" / "main.py", "src.main"),
        (build_dir / "api" / "index.py", "api.index"),
        (build_dir / "api" / "main.py", "api.main"),
        (build_dir / "app" / "__init__.py", "app"),
    ]

    fastapi_re = re.compile(r"^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(?:FastAPI|Starlette)\s*\(", re.MULTILINE)
    flask_re = re.compile(r"^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*Flask\s*\(", re.MULTILINE)
    flask_factory_re = re.compile(r"^\s*def\s+create_app\s*\(", re.MULTILINE)

    # 3. FastAPI / Starlette ASGI app detection
    for file_path, module_name in candidate_files:
        if not file_path.exists():
            continue
        source = file_path.read_text(encoding="utf-8", errors="ignore")
        match = fastapi_re.search(source)
        if match or ("fastapi" in deps_text and "app =" in source):
            app_var = match.group(1) if match else "app"
            if "uvicorn" not in deps_text:
                extra_pkgs.append("uvicorn")
            return (
                f"exec uvicorn {module_name}:{app_var} --host 0.0.0.0 --port ${{PORT}}",
                extra_pkgs,
            )

    # 4. Flask WSGI app detection
    for file_path, module_name in candidate_files:
        if not file_path.exists():
            continue
        source = file_path.read_text(encoding="utf-8", errors="ignore")
        match = flask_re.search(source)
        if match:
            app_var = match.group(1)
            if "gunicorn" not in deps_text:
                extra_pkgs.append("gunicorn")
            return (
                f"exec gunicorn {module_name}:{app_var} --bind 0.0.0.0:${{PORT}}",
                extra_pkgs,
            )
        if "flask" in deps_text and flask_factory_re.search(source):
            if "gunicorn" not in deps_text:
                extra_pkgs.append("gunicorn")
            return (
                f"exec gunicorn '{module_name}:create_app()' --bind 0.0.0.0:${{PORT}}",
                extra_pkgs,
            )

    # 5. Plain Python entrypoint script
    for script_name in ("main.py", "app.py", "server.py", "run.py", "app/main.py", "src/main.py"):
        if (build_dir / script_name).exists():
            return f"exec python {script_name}", extra_pkgs

    raise UnsupportedStackError(
        "Unsupported project: please add a valid repository for the selected stack (Python). "
        "Could not find a Python web entrypoint (e.g. main.py, app.py, manage.py, or Procfile)."
    )


def python_dockerfile(build_dir: Path, port: int = 8000) -> bool:
    normalized_port = normalize_port(port, default=8000)
    docker_file = build_dir / "Dockerfile"

    has_requirements = (build_dir / "requirements.txt").exists()
    has_pyproject = (build_dir / "pyproject.toml").exists()
    if not has_requirements and not has_pyproject:
        raise UnsupportedStackError(
            "Unsupported project: please add a valid repository for the selected stack (Python). "
            "Missing requirements.txt or pyproject.toml."
        )

    deps_parts: list[str] = []
    if has_requirements:
        deps_parts.append(
            (build_dir / "requirements.txt").read_text(encoding="utf-8", errors="ignore")
        )
    if has_pyproject:
        deps_parts.append(
            (build_dir / "pyproject.toml").read_text(encoding="utf-8", errors="ignore")
        )
    deps_text = "\n".join(deps_parts).lower()

    start_shell_cmd, extra_pkgs = _detect_python_start_command(build_dir, deps_text)
    extra_str = f" {' '.join(extra_pkgs)}" if extra_pkgs else ""

    lines = [
        "FROM python:3.12-slim",
        "WORKDIR /app",
        "ENV PYTHONDONTWRITEBYTECODE=1",
        "ENV PYTHONUNBUFFERED=1",
        f"ENV PORT={normalized_port}",
        "ENV HOST=0.0.0.0",
        f'ENV GUNICORN_CMD_ARGS="--bind=0.0.0.0:{normalized_port}"',
        "RUN useradd -m -u 1001 appuser",
    ]

    if has_requirements:
        lines.extend(
            [
                "COPY requirements.txt ./",
                f"RUN pip install --no-cache-dir -r requirements.txt{extra_str}",
                "COPY --chown=appuser:appuser . .",
            ]
        )
    else:
        lines.extend(
            [
                "COPY --chown=appuser:appuser . .",
                f"RUN pip install --no-cache-dir .{extra_str}",
            ]
        )

    escaped_cmd = start_shell_cmd.replace('"', '\\"')
    lines.extend(
        [
            "USER appuser",
            f"EXPOSE {normalized_port}",
            f'CMD ["sh", "-c", "{escaped_cmd}"]',
        ]
    )

    docker_file.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return docker_file.exists()


def detect_repo_stack(build_dir: Path) -> str:
    """Auto-detect stack for legacy projects where stack was not explicitly selected."""
    pkg_path = build_dir / "package.json"
    pkg_json: dict | None = None
    if pkg_path.exists():
        try:
            parsed = json.loads(pkg_path.read_text(encoding="utf-8"))
            if isinstance(parsed, dict):
                pkg_json = parsed
        except json.JSONDecodeError:
            pkg_json = None

    root_files = {p.name for p in build_dir.iterdir() if p.name != ".git"}
    has_next, has_nest, has_react, _, _ = _detect_js_flavors(root_files, pkg_json)
    if has_next:
        return "nextjs"
    if has_nest:
        return "nestjs"
    if has_react:
        return "react"
    if pkg_json is not None:
        return "node"
    if (build_dir / "requirements.txt").exists() or (build_dir / "pyproject.toml").exists():
        return "python"
    raise UnsupportedStackError(
        "Unsupported project stack: no supported framework manifest found."
    )


def prepare_dockerfile(
    build_dir: Path,
    selected_stack: str | None,
    port: int | str | None = 3000,
) -> bool:
    stack_key = normalize_stack(selected_stack) if selected_stack else detect_repo_stack(build_dir)

    all_paths: set[str] = set()
    for p in build_dir.rglob("*"):
        if ".git" in p.parts or "node_modules" in p.parts:
            continue
        if p.is_file():
            all_paths.add(p.relative_to(build_dir).as_posix())

    pkg_json: dict | None = None
    pkg_file = build_dir / "package.json"
    if pkg_file.exists():
        try:
            parsed = json.loads(pkg_file.read_text(encoding="utf-8"))
            if isinstance(parsed, dict):
                pkg_json = parsed
        except json.JSONDecodeError as err:
            raise UnsupportedStackError("Invalid package.json in repository root.") from err

    validate_stack_manifest(
        all_paths=all_paths,
        pkg_json=pkg_json,
        selected_stack=stack_key,
    )

    # Preserve custom Dockerfile if repository already ships one after passing stack check
    if (build_dir / "Dockerfile").exists():
        logger.info("Using repository's existing Dockerfile for %s project", stack_key)
        return True

    default_port = 8000 if stack_key == "python" else 3000
    normalized_port = normalize_port(port, default=default_port)

    generators: dict[str, Callable[[Path, int], bool]] = {
        "nextjs": nextjs_dockerfile,
        "react": react_dockerfile,
        "nestjs": nestjs_dockerfile,
        "node": node_dockerfile,
        "python": python_dockerfile,
    }
    generator = generators[stack_key]
    logger.info("Generating %s Dockerfile (port=%s) in %s", stack_key, normalized_port, build_dir)
    created = generator(build_dir, normalized_port)
    if not created:
        raise DockerfileGenerationError(
            f"Failed to generate Dockerfile for {SUPPORTED_STACKS[stack_key]}."
        )
    return True


def handle_remove_error(func: Callable[[str], object], path: str, exc: BaseException) -> None:
    os.chmod(path, stat.S_IWRITE)
    func(path)


def clone_repo(
    repo_url: str,
    deployment_id: str,
    on_log: Callable[[str], None] | None = None,
) -> tuple[Path, str]:
    canonical_url, repo_name = normalize_github_repo_url(repo_url)
    folder = Path("builds") / f"{repo_name}-{deployment_id}"
    if folder.exists():
        shutil.rmtree(folder, onexc=handle_remove_error)
        if folder.exists():
            raise GitCloneError(f"Failed to clean existing build folder: {repo_name}")

    build_dir = folder.resolve()
    build_dir.parent.mkdir(parents=True, exist_ok=True)
    git_env = {
        **os.environ,
        "GIT_TERMINAL_PROMPT": "0",
        "GCM_INTERACTIVE": "never",
    }
    try:
        with subprocess.Popen(
            ["git", "clone", "--depth", "1", canonical_url, str(build_dir)],
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            bufsize=1,
            env=git_env,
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
                    "Git clone failed. Since this is a portfolio project, please make sure the GitHub repository exists and is public."
                )

        return build_dir, repo_name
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
