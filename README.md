# Mini-PaaS

A single-host, self-hosted Platform as a Service (PaaS) built to turn public GitHub repositories into isolated, health-checked containers routed dynamically behind Traefik—without mounting `/var/run/docker.sock` on the reverse proxy.

Built as a full-stack + systems/DevOps portfolio project featuring **Next.js 16**, **FastAPI**, **PostgreSQL + Drizzle ORM**, **Redis Streams (SSE)**, **Docker BuildKit**, **gVisor (`runsc`)**, and **Traefik v3**.

![Next.js 16](https://img.shields.io/badge/Next.js-16-000000?logo=next.js&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-Python-009688?logo=fastapi&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-7-DC382D?logo=redis&logoColor=white)
![Traefik](https://img.shields.io/badge/Traefik-v3.8-24A1C1?logo=traefikproxy&logoColor=white)
![gVisor](<https://img.shields.io/badge/Sandbox-gVisor%20(runsc)-4285F4>)

---

## Demo Video

> **Watch the walkthrough:**
>
> [![Mini-PaaS demo video thumbnail featuring the project interface and a preview of the deployment workflow, including stack selection, live build logs, and container routing, set in a software development environment](./docs/demo-thumbnail.png)](https://video-link-here)

**What the demo covers:** Stack selection & pre-flight Git validation → live BuildKit log streaming → zero-downtime redeploy cutover → encrypted environment variables & one-click rollback → clean resource/network deletion.

---

## Why This Project Exists

Most self-hosted PaaS clones assume trusted users and mount `/var/run/docker.sock` directly on the reverse proxy while running apps on one shared Docker network. Mini-PaaS explores the harder systems mechanics underneath platforms like Railway and Vercel:

- **Programmatic builds & orchestration:** Generating hardened multi-stage Dockerfiles, driving BuildKit via CLI, and managing full container/network lifecycles from Python.
- **Stronger runtime isolation:** Sandboxing deployed apps in **gVisor (`runsc`)** with dropped Linux capabilities, strict CPU/memory/PID caps, and one isolated bridge network per deployment.
- **Reduced proxy attack surface:** Running **Traefik v3** strictly on the **File Provider** with atomic YAML swaps so the reverse proxy never touches the Docker socket.

> **Security note on hosting:** Mini-PaaS is designed as a single-host demo/lab environment running locally on an Ubuntu Server VM (rather than an open multi-tenant public service where arbitrary users could consume host CPU/RAM).

---

## Architecture

```mermaid
flowchart TB
    Browser["Browser (Next.js UI + Deployed Apps)"]

    subgraph ControlPlane["Control Plane & Data"]
        Web["Next.js 16 (App Router)\nHeroUI v3 · Better-Auth · Drizzle ORM"]
        API["FastAPI Control Plane\nJWKS Auth · SSE Streams · Lifecycle Ops"]
        Worker["Unified Python Worker\nBuildKit · Health Checks · Cutover"]
        PG[("PostgreSQL 16\nSource of Truth")]
        Redis[("Redis 7\nBuild Queue · Streams · Log Buffer")]
    end

    subgraph Edge["Edge Routing (No docker.sock)"]
        Traefik["Traefik v3.8\nFile Provider (--providers.file.watch)"]
        DynYAML["Atomic Dynamic YAML\n.{project_id}.yml.tmp → {project_id}.yml"]
    end

    subgraph Sandbox["Isolated Runtime Per Deployment"]
        Net1["minipaas-deploy-{v1}"]
        App1["App v1 (Stopped / Rollback Ready)\ngVisor runsc"]
        Net2["minipaas-deploy-{v2}"]
        App2["App v2 (Active)\ngVisor runsc · cap_drop ALL"]
    end

    Browser -->|Dashboard & Auth| Web
    Browser -->|SSE Logs & API| API
    Browser -->|[http://project-id.localhost](http://project-id.localhost)| Traefik

    Web --> PG
    Web --> API
    API --> PG
    API --> Redis
    Worker --> Redis
    Worker --> PG

    Worker -.->|os.replace| DynYAML
    Traefik -->|Watches| DynYAML
    Traefik -.->|Connected to active net only| Net2
    Net2 --- App2
    Net1 --- App1
```

### Zero-Downtime Redeploy & Rollback Sequence

New versions boot and pass health checks **before** Traefik swaps traffic or the previous container is stopped.

```mermaid
sequenceDiagram
    participant UI as Next.js UI
    participant API as FastAPI
    participant W as Worker
    participant D as Docker / gVisor
    participant T as Traefik v3
    participant DB as PostgreSQL

    UI->>API: Trigger deploy / redeploy
    API->>DB: Record queued deployment
    API->>W: Enqueue job via Redis
    W->>D: Shallow clone + docker buildx build --load
    W->>D: Boot v2 on minipaas-deploy-{v2} (runtime=runsc)
    W->>D: ~2s boot check + internal port health check
    alt v2 fails to boot or pass health check
        W->>D: Cleanup v2 container, image & network
        W->>DB: Mark v2 failed (v1 stays live)
    else v2 is healthy
        W->>T: Connect minipaas-traefik to v2 network
        W->>T: Atomic swap .{project_id}.yml.tmp → {project_id}.yml
        W->>DB: Set v1 stopped, v2 running, update active_deployment_id
        W->>UI: Publish SSE running event
        W->>T: Disconnect Traefik from v1 network
        W->>D: Stop v1 (kept on disk for instant rollback)
    end
```

---

## Core Features

### Multi-Stack Detection & Pre-Flight Validation

- **2-step stack selector** (`/dashboard/projects/new`) supporting **Next.js**, **React**, **NestJS**, **Node.js Server**, and **Python** (public GitHub repos only), with automatic slug and default port detection (`3000` for JS/TS, `8000` for Python).
- **Pre-flight repo check (`validate_remote_repo_for_stack`):** Runs a blobless `git clone --depth 1 --filter=blob:none --no-checkout` (`GIT_TERMINAL_PROMPT=0`) before creating a `Project` row—verifying reachability and stack match immediately without hitting GitHub's 60/hr unauthenticated REST rate limit.
- **Custom `Dockerfile` support:** Preserves a repository's own `Dockerfile` if present; otherwise synthesizes a non-root, multi-stage `Dockerfile` compatible with `cap_drop=["ALL"]`:
  - **Next.js (`node:26-alpine`):** Supports `output: "standalone"` (`.next/standalone/server.js`) and standard `npx next start -H 0.0.0.0 -p ${PORT}` as `USER node`.
  - **React (`node:26-alpine`):** Serves Vite (`dist/`), CRA (`build/`), or `out/` static bundles via `serve@14` as `USER node` (avoiding Nginx `CAP_CHOWN`/`CAP_SETUID` failures under `cap_drop=["ALL"]`).
  - **NestJS (`node:26-alpine`):** Compiles TypeScript and runs `start:prod` / `dist/main.js` as `USER node`.
  - **Node.js (`node:26-alpine`):** Handles optional `build` plus `npm start`, `package.json#main`, or entry script as `USER node`.
  - **Python (`python:3.12-slim`):** Auto-detects `Procfile`, Django (`manage.py` + `gunicorn`), FastAPI/Starlette (`uvicorn`), Flask (`gunicorn` / `create_app()`), or entry scripts as `USER appuser`.

### Lifecycle Controls, Rollbacks & Resource Cleanup

- **Start & Restart:** Asynchronous boot flow moves deployments to `deploying` (**Booting** in UI) and runs health-checked cutover in a background thread before flipping to **Live**.
- **Stop:** Removes the Traefik route file first, disconnects Traefik, stops the container on disk, clears `projects.active_deployment_id`, marks the row `stopped`, and emits an SSE event.
- **Redeploy:** Guards against duplicate concurrent builds (`409 Conflict`) while keeping the active deployment serving traffic until cutover.
- **One-Click Rollback:** Boots an older stopped container (recreating it from its local image if `env_vars` changed since it was built), waits for health checks, swaps Traefik atomically, and retires the previous live container.
- **Full Deletion Cleanup:** Guarded by HeroUI `AlertDialog` confirmations; removes routes (when active), containers, images, Redis stream/log keys, and isolated `minipaas-deploy-*` bridge networks to prevent exhausting Docker's default 31-bridge network pool.
- **Traefik Startup Reconciliation:** FastAPI's `lifespan` hook (`engine/app/main.py`) calls `sync_traefik_networks()` to re-attach `minipaas-traefik` to running `io.minipaas.project_id` networks if Traefik is recreated.

### Encrypted Environment Variables

- **AES-256-GCM at rest (`engine/app/core/crypto.py`):** Values are encrypted with a 256-bit key derived from `ENV_ENCRYPTION_KEY`, a fresh 96-bit random nonce per write, and associated authenticated data (`AAD = "{project_id}:{key}"`).
- **In-memory injection & redaction:** Decrypted only when booting containers (`containers.run(..., environment=...)`) or on explicit owner reveal requests (`GET /api/v1/projects/{id}/env/{env_id}/reveal`). Secret values (4+ chars) are scrubbed as `[REDACTED]` in build log streams.
- **Environment UI (`/dashboard/projects/[id]/environment`):** Right-side HeroUI `Drawer` with **Single Variable** (with smart `KEY=VALUE` paste detection and secret mask `Switch`) and **Bulk `.env` Paste** tabs.
- **Drift detection:** Tracks `projects.env_updated_at` to display warning banners and interactive **Redeploy Now** toasts whenever variables change relative to the active deployment.

### Live Build & Runtime Logs

- **Console UI (`/dashboard/projects/deployments/[deploymentId]`):** Tabbed HeroUI viewer separating **Build Logs** and **Runtime Logs**.
- **Build Logs:** Streamed line-by-line via Redis Stream SSE (`type: "build_log"`), buffered in Redis (`24h` TTL), and persisted to `deployments.build_logs` (200 KB cap).
- **Runtime Logs:** Reads live container `stdout`/`stderr` (`GET /api/v1/deployments/{id}/logs?kind=runtime`) with live tail pause/resume, auto-follow, search filtering, and one-click copy.
- **UI Privacy Hygiene:** Displays sequential `Deployment #1, #2, ...` labels, **Open App**, and **Copy Live URL** actions instead of exposing raw UUIDs, internal container names, image tags, or host paths in the UI.

---

## Security & Isolation Model

| Layer                 | Implementation                                                                    | Why It Matters                                                                                                   |
| :-------------------- | :-------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------- |
| **Container Sandbox** | gVisor (`runtime="runsc"`)                                                        | User-space kernel intercepts app syscalls before they hit the host Linux kernel.                                 |
| **Least Privilege**   | `cap_drop=["ALL"]`, `no-new-privileges:true`, `privileged=False`, non-root `USER` | Blocks privilege escalation and limits blast radius inside app containers.                                       |
| **Resource Caps**     | `512m` RAM/swap, `0.5` CPU (`nano_cpus=500_000_000`), `100` PIDs                  | Prevents noisy-neighbor apps or fork bombs from starving the host VM.                                            |
| **Network Isolation** | One bridge network per deployment (`minipaas-deploy-{id}`)                        | Deployed apps cannot see or scan one another; Traefik joins only active networks.                                |
| **Reverse Proxy**     | Traefik v3 File Provider (no `/var/run/docker.sock` mount)                        | Compromising the proxy does not grant Docker daemon access.                                                      |
| **Auth & Ownership**  | Better-Auth (`drizzleAdapter` + `jwt` / `jwks`) verified in FastAPI (`deps.py`)   | Enforces `401` on missing/invalid JWTs and `403` on `Project.user_id` or `io.minipaas.user_id` label mismatches. |
| **Secrets at Rest**   | AES-256-GCM with per-write 96-bit nonce + `AAD`                                   | Ties ciphertext to the specific `project_id:key` pair and prevents value swapping across rows.                   |

---

## Engineering Challenges Solved

1. **Legacy Docker SDK Dropping `node_modules`:** Python's `docker_client.api.build` uses Docker's legacy v1 builder, which dropped `node_modules` during multi-stage `COPY --from` steps. Switching to `subprocess.Popen` invoking `docker buildx build --load --progress=plain` fixed multi-stage builds while keeping live log streaming and existing `containers.run` orchestration untouched.
2. **Self-Stopping New Deployments (`Exited (143)`):** `retire_old_deployments()` initially compared a 12-character `short_id` against Docker's 64-character full `container.id`, causing every new deploy to send `SIGTERM` to itself seconds after boot. Checking full 64-char IDs (with a defensive `.short_id` check) fixed zero-downtime cutovers.
3. **Static SPAs Crashing Under `cap_drop=["ALL"]`:** Serving React builds with Nginx failed without `CAP_CHOWN`/`CAP_SETUID`. Switching React outputs to `serve@14` under non-root `USER node` kept capability dropping intact across every stack.
4. **Slow Host (VirtualBox + gVisor) Boot Timeouts & DB Pool Exhaustion:** Increased boot/build timeouts (`CONTAINER_BOOT_TIMEOUT_SECONDS=900`, `BUILD_TIMEOUT_SECONDS=1200`), built a multi-tool internal `HEALTHCHECK` (`nc`, `wget`, `curl`, `node`, `python3` socket fallback), and refactored the 15-minute SSE handler so it does not hold open SQLAlchemy pool connections.
5. **HeroUI v3 Token Collisions:** Removed conflicting duplicate `--muted` / `--accent` CSS variable overrides in `web/src/app/globals.css` to restore Light/Dark mode contrast across `Drawer` and `Tabs`.

---

## Tech Stack

- **Frontend (`web/`):** Next.js 16 (App Router), TypeScript, HeroUI v3, Tailwind CSS, Drizzle ORM, Better-Auth (`jwt` + `jwks` plugins), `pnpm`
- **Engine (`engine/`):** Python, FastAPI, unified async worker (`uv`), SQLAlchemy / PostgreSQL driver, `redis-py`, `cryptography` (`AESGCM`), Docker SDK (`docker`) + BuildKit CLI (`docker buildx`)
- **Infrastructure:** PostgreSQL 16 (`postgres:16-alpine`), Redis 7 (`redis:7-alpine`), Traefik v3.8 (`traefik:v3.8`), gVisor (`runsc`), Docker Compose (`docker-compose.yaml`)

---

## API Overview (Authenticated via Better-Auth JWT)

| Method   | Endpoint                                     | Purpose                                                          |
| :------- | :------------------------------------------- | :--------------------------------------------------------------- |
| `GET`    | `/api/v1/deployments/{id}/events`            | SSE stream for deployment phases and live `build_log` lines      |
| `GET`    | `/api/v1/deployments/{id}/logs?kind=runtime` | Live container `stdout`/`stderr` logs                            |
| `POST`   | `/api/v1/deployments/{id}/stop`              | Remove route, disconnect Traefik, stop container                 |
| `POST`   | `/api/v1/deployments/{id}/start`             | Async health-checked boot + cutover                              |
| `POST`   | `/api/v1/deployments/{id}/restart`           | Async health-checked restart + cutover                           |
| `POST`   | `/api/v1/deployments/{id}/redeploy`          | Queue fresh build from GitHub (`409` if build active)            |
| `POST`   | `/api/v1/projects/{id}/new-deployment`       | Trigger a new deployment for a project                           |
| `POST`   | `/api/v1/deployments/{id}/rollback`          | Boot previous version (recreating if env changed) & swap Traefik |
| `DELETE` | `/api/v1/deployments/{id}`                   | Delete container, image, Redis keys, route (if active) & network |
| `DELETE` | `/api/v1/projects/{id}`                      | Delete project and clean up all associated Docker resources      |
| `GET`    | `/api/v1/projects/{id}/env/{env_id}/reveal`  | Owner-only decryption and reveal of an environment variable      |

---

## Repository Layout

```text
mini-paas/
├── docker-compose.yaml                      # PostgreSQL 16, Redis 7, Traefik v3.8
├── engine/
│   └── app/
│       ├── main.py                          # FastAPI app + lifespan sync_traefik_networks()
│       ├── api/
│       │   └── deps.py                      # Better-Auth JWKS verification & ownership guards
│       ├── clients/
│       │   └── traefik/dynamic/             # Bind-mounted Traefik YAML directory (.gitkeep)
│       ├── core/
│       │   ├── config.py                    # Timeouts & runtime configuration
│       │   └── crypto.py                    # AES-256-GCM env var encryption
│       └── workers/
│           └── worker.py                    # Unified build, health-check & cutover worker
└── web/
    ├── drizzle/                             # Versioned SQL migrations (0006–0009+)
    └── src/app/
        ├── globals.css                      # HeroUI v3 theme variables
        └── dashboard/projects/
            ├── new/                         # 2-step stack selector & pre-flight validation
            ├── [id]/environment/            # Encrypted env vars + right-side Drawer
            └── deployments/[deploymentId]/  # Live build & runtime logs console
```

---

## Local Setup (Ubuntu Linux + gVisor)

### Prerequisites

- Linux host or Ubuntu Server VM with **Docker Engine**, **Docker BuildKit (`buildx`)**, and **gVisor (`runsc`)** registered as a Docker runtime
- **Node.js** + **`pnpm`** (for `web/`)
- **Python 3.12+** + **`uv`** (for `engine/`)
- **`git`** installed on the host running `engine/`

### 1. Start Core Infrastructure

From the repository root, bring up PostgreSQL (`5444:5432`), Redis (`6379:6379`), and Traefik (`80:80`):

```bash
docker compose up -d
```

### 2. Configure Environment Variables

Create `.env` files in `web/` and `engine/` matching your local setup (never commit real secrets). Key variables include:

```env
# Database & Redis
DATABASE_URL="postgres://minipaas:<password>@localhost:5444/minipaas"
REDIS_URL="redis://localhost:6379"

# Auth (Better-Auth)
BETTER_AUTH_SECRET="<random-32+-char-secret>"
BETTER_AUTH_URL="http://localhost:3000"

# Engine & Routing
BASE_DOMAIN="localhost"
ENV_ENCRYPTION_KEY="<strong-random-key>"
CONTAINER_BOOT_TIMEOUT_SECONDS=900
BUILD_TIMEOUT_SECONDS=1200
```

### 3. Apply Database Migrations & Start `web/`

```bash
cd web
pnpm install
pnpm db:migrate
pnpm dev
```

### 4. Start the FastAPI Control Plane & Unified Worker

In two terminals inside `engine/`:

```bash
# Terminal 1 — FastAPI API
uv run uvicorn app.main:app --reload --host 0.0.0.0 --port 8000

# Terminal 2 — Unified Build & Deployment Worker
uv run python -m app.workers.worker
```

Open `http://localhost:3000` in your browser. Deployed apps resolve at `http://{project_id}.{BASE_DOMAIN}` (default `http://{project_id}.localhost`).

---

## Why Not Just Use Coolify?

For real client production servers, using an established tool like **Coolify** (or plain Docker Compose + GitHub Actions) makes more sense than maintaining a custom PaaS—Coolify already solves multi-server SSH orchestration, automatic Let's Encrypt TLS, backups, and managed databases.

Mini-PaaS exists for two deliberate reasons:

1. **Learning the internals:** Implementing BuildKit pipelines, async workers, health-checked cutovers, and Docker networking directly rather than treating deployment platforms as black boxes.
2. **Exploring a stricter single-host sandbox model:** Coolify's security model assumes trusted team members who control the server (write access to Compose/host mounts maps to root on the host), whereas Mini-PaaS practices isolating untrusted app containers via **gVisor (`runsc`)**, dropped capabilities, per-deployment networks, and a reverse proxy with zero Docker socket access.

---

## Known Trade-Offs & Roadmap (v2)

- **Background-thread boot operations:** `start` / `restart` run `_complete_container_boot_and_cutover()` inside a FastAPI background thread; if the API restarts mid-boot, a deployment can remain in `deploying`. Moving those operations into the Redis worker queue is the next reliability upgrade.
- **Single-command Compose packaging:** Containerizing `web` (`output: "standalone"` + one-shot `drizzle-kit migrate` service), `api`, and `worker` (with `docker` CLI + `buildx` plugin) alongside `postgres`, `redis`, and `traefik`.
- **Interactive browser terminal:** `@xterm/xterm` connected to a FastAPI WebSocket bridged to `docker exec /bin/sh` with short-lived JWTs.
- **Zero-config multi-language builds:** Plugging **Railpack** in front of the existing `docker buildx build` command for automatic build plans beyond the 5 built-in stack templates.
- **Custom domains & TLS:** Adding Let's Encrypt resolvers and custom domain mapping in Traefik for VPS deployments.
