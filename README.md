# Mini-PaaS

A single-host, self-hosted Platform as a Service (PaaS) that turns public GitHub repositories into sandboxed, health-checked containers routed dynamically behind Traefik—**without mounting `/var/run/docker.sock` on the reverse proxy**.

Built as a full-stack + systems/DevOps engineering project featuring **Next.js 16**, **FastAPI**, **PostgreSQL 16 + Drizzle ORM & SQLAlchemy 2**, **Better-Auth (JWKS)**, **Redis Streams (SSE)**, **Docker BuildKit**, **gVisor (`runsc`)**, and **Traefik v3.8**.

![Next.js 16](https://img.shields.io/badge/Next.js-16.5-000000?logo=next.js&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-Python%203.13+-009688?logo=fastapi&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-7-DC382D?logo=redis&logoColor=white)
![Traefik](https://img.shields.io/badge/Traefik-v3.8-24A1C1?logo=traefikproxy&logoColor=white)
![gVisor](<https://img.shields.io/badge/Sandbox-gVisor%20(runsc)-4285F4>)

---

## Demo Walkthrough

[![Mini-PaaS Demo Walkthrough](https://f963azzy5t.ufs.sh/f/4cfBIFxvJVmAMeV889UxYItsW7hOqpRJ8ijBQDSenaGKwoN1)](https://f963azzy5t.ufs.sh/f/4cfBIFxvJVmAHbRXFqYO2q1JAKenMId0kWUs4y3mRHTYQg5u)

[![Watch Demo Walkthrough](https://img.shields.io/badge/%E2%96%B6%20Watch%20Full%20Demo%20Walkthrough-Video-FF0000?style=for-the-badge)](https://f963azzy5t.ufs.sh/f/4cfBIFxvJVmAHbRXFqYO2q1JAKenMId0kWUs4y3mRHTYQg5u)

**What the walkthrough demonstrates:**
Stack selection & pre-flight GitHub verification → live BuildKit log streaming over SSE → gVisor container boot & zero-downtime Traefik cutover → AES-256-GCM encrypted environment variables with redeploy drift detection → one-click rollback & full container/network cleanup.

---

## Why This Project Exists

Most lightweight self-hosted PaaS clones assume trusted users, mount `/var/run/docker.sock` directly into the reverse proxy, and place every deployed container onto one shared bridge network. Mini-PaaS explores the systems mechanics underneath platforms like Vercel and Railway:

- **Programmatic builds & orchestration:** Verifying remote Git trees before project creation, synthesizing non-root multi-stage Dockerfiles for 5 stacks, driving BuildKit via CLI, and managing container/network lifecycles from Python.
- **Stronger runtime isolation:** Sandboxing deployed apps inside **gVisor (`runsc`)** with all Linux capabilities dropped (`cap_drop=["ALL"]`), `no-new-privileges`, strict CPU/memory/PID caps, and one dedicated bridge network per deployment.
- **Zero-socket reverse proxy:** Running **Traefik v3.8** strictly on the **File Provider** (`--providers.file.watch=true`) with atomic `.tmp` -> `.yml` file swaps so a compromised proxy never gains Docker daemon root access.

> **Scope note:** Mini-PaaS is designed as a single-host architecture/portfolio lab running on an Ubuntu Server environment (supporting public GitHub repositories), rather than an open multi-tenant commercial host.

---

## Architecture

```mermaid
flowchart TB
    Browser["Browser (Dashboard UI + Deployed Apps)"]

    subgraph ControlPlane["Control Plane & State"]
        Web["Next.js 16 (App Router · HeroUI v3 · Better-Auth · Drizzle)"]
        API["FastAPI Control Plane (JWKS Verify · Lifecycle · SSE)"]
        Worker["Unified Python Worker (BuildKit · Health Probes · Cutover)"]
        PG[("PostgreSQL 16 (Users · JWKS · Projects · Encrypted Env)")]
        Redis[("Redis 7 (Build Queue · Event Streams · 24h Log Buffer)")]
    end

    subgraph Edge["Edge Proxy (No docker.sock)"]
        Traefik["Traefik v3.8 (--providers.file.directory + watch)"]
        DynYAML["Atomic Route File (.{project_id}.yml.tmp -> {project_id}.yml)"]
    end

    subgraph Sandbox["Per-Deployment Isolated Runtime"]
        Net1["Bridge: minipaas-deploy-{v1}"]
        App1["Container v1 (Stopped · Rollback Ready · runsc)"]
        Net2["Bridge: minipaas-deploy-{v2}"]
        App2["Container v2 (Active · runsc · cap_drop ALL)"]
    end

    Browser -->|"Auth, SSR Overview & JWT Issuance"| Web
    Browser -->|"Bearer JWT REST + SSE Streams"| API
    Browser -->|"http://{project_id}.localhost"| Traefik

    Web -->|"Sessions & JWKS Keys"| PG
    API -->|"Verify JWKS & Persist State"| PG
    API -->|"Queue Jobs & Read Streams"| Redis
    Worker -->|"BRPOP Jobs & XADD Logs/Events"| Redis
    Worker -->|"Sync Deployment & Project State"| PG

    Worker -.->|"Atomic os.replace()"| DynYAML
    API -.->|"Stop / Start / Rollback Routes"| DynYAML
    Traefik -->|"File Watcher"| DynYAML
    Traefik -.->|"Attached to active network only"| Net2
    Net2 --- App2
    Net1 --- App1
```

### Zero-Downtime Redeploy & Rollback Sequence

New versions (and rolled-back versions) boot inside their own isolated bridge network and pass internal port health checks **before** Traefik attaches, swaps route YAML, or stops the previous live container.

```mermaid
sequenceDiagram
    participant UI as Browser (Next.js)
    participant API as FastAPI
    participant W as Worker / Boot Monitor
    participant D as Docker + gVisor (runsc)
    participant T as Traefik v3
    participant DB as PostgreSQL

    UI->>API: POST /projects/{id}/new-deployment (or /deployments/{id}/redeploy)
    API->>DB: Insert queued deployment (409 if build already active)
    API->>W: LPUSH job to Redis build queue
    W->>D: Shallow git clone + docker buildx build --load
    W->>D: Boot v2 on minipaas-deploy-{v2} (runtime=runsc, decrypted env)
    W->>D: ~2s immediate crash check + internal TCP/HTTP health polling
    alt v2 crashes or fails health check timeout
        W->>D: Remove v2 container & minipaas-deploy-{v2} network
        W->>DB: Mark v2 failed (v1 stays live with zero downtime)
    else v2 reports healthy
        W->>T: Attach minipaas-traefik to minipaas-deploy-{v2}
        W->>T: Atomic os.replace(.{project_id}.yml.tmp -> {project_id}.yml)
        W->>DB: Mark v1 stopped, v2 running, update active_deployment_id
        W->>UI: Emit SSE status_changed=running
        W->>T: Disconnect minipaas-traefik from minipaas-deploy-{v1}
        W->>D: Stop v1 container (preserved on disk for fast rollback)
    end
```

---

## Core Features

### 1. Stack Selector, Pre-Flight Git Validation & Hardened Dockerfiles
- **2-step stack picker (`/dashboard/projects/new`):** Supports **Next.js**, **React**, **NestJS**, **Node.js Server**, and **Python** (public GitHub repositories), auto-suggesting the project name and default port (`3000` for JS/TS stacks, `8000` for Python).
- **Pre-flight verification (`validate_remote_repo_for_stack`):** Runs a metadata-only `git clone --depth 1 --filter=blob:none --no-checkout` (`GIT_TERMINAL_PROMPT=0`) *before* inserting a `Project` row—rejecting private/unreachable repos or stack mismatches with HTTP `400` without hitting GitHub's 60-req/hr unauthenticated REST rate limit.
- **Custom `Dockerfile` preservation + 5 non-root templates:** If a verified repo already ships a `Dockerfile`, Mini-PaaS uses it; otherwise it generates a multi-stage `Dockerfile` compatible with `cap_drop=["ALL"]`:
  - **Next.js (`node:26-alpine`):** Supports both `output: "standalone"` (`.next/standalone/server.js`) and standard `npx next start -H 0.0.0.0 -p ${PORT}` as `USER node`.
  - **React (`node:26-alpine`):** Builds Vite (`dist/`), CRA (`build/`), or `out/` static bundles and serves SPA routes with `serve@14` on `0.0.0.0:${PORT}` as `USER node` (avoiding Nginx `CAP_CHOWN`/`CAP_SETUID` failures under `cap_drop=["ALL"]`).
  - **NestJS (`node:26-alpine`):** Compiles TypeScript (`npm run build`) and runs production `start:prod` / `dist/main.js` as `USER node`.
  - **Node.js Server (`node:26-alpine`):** Runs optional `build` plus `npm start`, `package.json#main`, or detected entry scripts as `USER node`.
  - **Python (`python:3.12-slim`):** Auto-detects `Procfile`, Django (`manage.py` + `gunicorn`), FastAPI/Starlette (`uvicorn`), Flask (`gunicorn` app or `create_app()` factory), or Python entry scripts as non-root `USER appuser`.

### 2. Lifecycle Controls, One-Click Rollback & Full Resource Cleanup
- **Start & Restart:** Asynchronous health-checked boot transitions the deployment to `deploying` (**Booting** in UI) and waits for internal port health checks in a background monitor before re-attaching Traefik and flipping to **Live**.
- **Stop:** Removes the Traefik YAML route first (so requests stop cleanly), disconnects Traefik from the deployment network, stops the container on disk, clears `projects.active_deployment_id`, sets status to `stopped`, and publishes an SSE update.
- **Redeploy:** Prevents concurrent builds per project (`409 Conflict`) while keeping the current live container online until the new build passes health checks.
- **One-Click Rollback:** Boots a previous stopped deployment while keeping current traffic online—automatically recreating the container from its local image with fresh decrypted `env_vars` if variables changed since that version was built—then swaps Traefik atomically once healthy.
- **Clean Deletion (Deployments & Projects):** Protected by HeroUI `AlertDialog` confirmations; removes active Traefik routes, containers, built images, Redis stream/log keys, and isolated `minipaas-deploy-*` bridge networks so Docker's default 31-bridge subnet pool is never exhausted.
- **Traefik Startup Reconciliation:** FastAPI's `lifespan` hook runs `sync_traefik_networks()` on boot so recreating `minipaas-traefik` automatically re-attaches it to all running `io.minipaas.project_id` networks.

### 3. AES-256-GCM Encrypted Environment Variables
- **Authenticated encryption at rest (`engine/app/core/crypto.py`):** Values are encrypted with a 256-bit key derived via SHA-256 from `ENV_ENCRYPTION_KEY`, a fresh 96-bit random nonce per write, and authenticated associated data (`AAD = "{project_id}:{key}"`) binding every ciphertext to its exact project and variable name.
- **In-memory runtime injection & build-log redaction:** Plaintext is decrypted in memory only when booting containers (`containers.run(..., environment=...)`) or when the verified project owner calls `/reveal`. Secret values (4+ characters) are scrubbed as `[REDACTED]` from build log streams.
- **Dedicated Environment UI (`/dashboard/projects/[id]/environment`):** Right-side HeroUI `Drawer` supporting **Single Variable** mode (with smart `KEY=VALUE` paste detection and secret mask `Switch`) and **Bulk `.env` Paste** mode.
- **Configuration drift detection:** Compares `projects.env_updated_at` against the active deployment timestamp to trigger interactive **Redeploy Now** warning toasts and persistent `<Alert status="warning">` banners whenever variables change.

### 4. Vercel-Style Live Build & Runtime Logs
- **Two-tab console (`/dashboard/projects/deployments/[deploymentId]`):** Built with HeroUI `Tabs` separating **Build Logs** and **Runtime Logs**.
- **Build Logs:** Streamed line-by-line over Redis Stream SSE (`type: "build_log"`), buffered in Redis (`24h` TTL for mid-build page refreshes), and persisted to `deployments.build_logs` (capped at 200 KB) for historical inspection.
- **Runtime Logs:** Fetches live container `stdout`/`stderr` with timestamps (`GET /api/v1/deployments/{id}/logs?kind=runtime`), live-tail pause/resume, auto-follow scrolling, line filtering, and one-click copy.
- **UI Privacy Hygiene:** Uses sequential `Deployment #1, #2, ...` labels and clean **Open App** / **Copy Live URL** controls rather than exposing internal Docker container names, image digests, raw UUIDs, or host filesystem paths.

---

## Security & Isolation Model

| Layer | Implementation | Why It Matters |
| :--- | :--- | :--- |
| **Syscall Sandbox** | gVisor (`runtime="runsc"`) | User-space application kernel intercepts container syscalls before they reach the host Linux kernel. |
| **Least Privilege** | `cap_drop=["ALL"]`, `no-new-privileges:true`, `privileged=False`, non-root `USER` | Strips Linux root capabilities and blocks setuid/privilege escalation inside app containers. |
| **Resource Quotas** | `512m` RAM & swap, `0.5` CPU (`nano_cpus=500_000_000`), `100` PIDs | Prevents runaway builds, memory leaks, or fork bombs from starving the host. |
| **Network Isolation** | Dedicated bridge per deployment (`minipaas-deploy-{short_id}`) | Containers cannot discover or scan neighbor deployments; Traefik joins only active networks. |
| **Reverse Proxy** | Traefik v3.8 File Provider (no `/var/run/docker.sock`) | Eliminates Docker-socket privilege escalation if the edge proxy is ever compromised. |
| **Auth & Ownership** | Better-Auth JWT (`EdDSA`/`RS256`/`ES256`) verified against Postgres `jwks` in FastAPI | Enforces `401` on missing/expired tokens and `403` on `Project.user_id` or `io.minipaas.user_id` mismatches. |
| **Secrets at Rest** | AES-256-GCM (`enc:v1:...`) with 96-bit random nonce + `project_id:key` AAD | Protects database snapshots and prevents cross-project or cross-key ciphertext tampering. |

---

## Engineering Challenges Solved

1. **Docker SDK Legacy Builder Dropping `node_modules`:** Python's `docker_client.api.build` invokes Docker's legacy v1 builder, which silently dropped `node_modules` across multi-stage `COPY --from` layers. Driving `docker buildx build --load --progress=plain` via `subprocess.Popen` (`DOCKER_BUILDKIT=1`) solved multi-stage builds while streaming plain-text progress straight to Redis SSE.
2. **Self-Terminating Cutovers (`Exited (143)`):** `retire_old_deployments()` originally compared a 12-char `short_id` against Docker's 64-char `container.id`, causing newly promoted deployments to `SIGTERM` themselves right after cutover. Comparing full 64-char IDs (with a defensive `short_id` check) made blue/green cutovers deterministic.
3. **Static React SPAs Failing Under `cap_drop=["ALL"]`:** Standard `nginx:alpine` images require `CAP_CHOWN` and `CAP_SETUID` at startup. Serving compiled React bundles with pre-installed `serve@14` under non-root `USER node` preserved `cap_drop=["ALL"]` across all 5 stacks.
4. **Slow VirtualBox + gVisor Startup & SQLAlchemy Pool Exhaustion:** Tuned build/boot budgets (`BUILD_TIMEOUT_SECONDS=1200`, `CONTAINER_BOOT_TIMEOUT_SECONDS=900`), added multi-binary internal health probes (`nc`, `wget`, `curl`, `node`, and `python3` socket fallback for `python:3.12-slim`), and refactored long-lived SSE connections to verify auth with a short-lived DB session instead of holding a SQLAlchemy pool connection open for 15 minutes.
5. **Authenticated Browser SSE & HeroUI v3 Theme Tokens:** Used `@microsoft/fetch-event-source` with cached/auto-refreshing Better-Auth JWTs (since native `EventSource` cannot send `Authorization: Bearer` headers) and resolved CSS variable collisions between shadcn sidebar utilities and HeroUI v3's `--muted` / `--accent` tokens.

---

## Tech Stack

- **Frontend (`web/`):** Next.js 16.5 (App Router), React 19, TypeScript, HeroUI v3 (`@heroui/react`), Tailwind CSS v4, TanStack Query v5, React Hook Form + Zod v4, `@microsoft/fetch-event-source`, Drizzle ORM (`postgres.js`), Better-Auth (`jwt` + `jwks`), `pnpm`
- **Control Plane & Worker (`engine/`):** Python 3.13+, FastAPI, SQLAlchemy 2.1 + `psycopg` (v3), `redis-py`, `PyJWT` + `cryptography` (`AESGCM` & JWKS public keys), `docker` SDK, Docker BuildKit CLI (`docker buildx`), `uv`
- **Infrastructure (`docker-compose.yaml`):** PostgreSQL 16 (`postgres:16-alpine`), Redis 7 (`redis:7-alpine`), Traefik v3.8 (`traefik:v3.8`), gVisor (`runsc`)

---

## API Overview

All `/api/v1/*` control routes require `Authorization: Bearer <Better-Auth JWT>` (except `GET /health`).

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/v1/projects` | Pre-flight validate public GitHub repo + stack, create project & queue build |
| `GET` | `/api/v1/projects` | List authenticated user's projects with active & latest deployment state |
| `GET` | `/api/v1/projects/{id}/detail` | Fetch single project summary, active deployment, and env drift state |
| `GET` | `/api/v1/projects/{id}` | List deployment history for a project |
| `POST` | `/api/v1/projects/{id}/new-deployment` | Queue a new deployment (`409` if a build is already running) |
| `DELETE` | `/api/v1/projects/{id}` | Delete project, Traefik route, all containers/images, networks & env vars |
| `GET` | `/api/v1/projects/{id}/env` | List project environment variables (secret values masked) |
| `POST` | `/api/v1/projects/{id}/env` | Encrypt (`AES-256-GCM`) and upsert an environment variable |
| `POST` | `/api/v1/projects/{id}/env/bulk` | Bulk encrypt & import parsed `.env` `KEY=VALUE` pairs |
| `GET` | `/api/v1/projects/{id}/env/{env_id}/reveal` | Owner-only decryption of a single secret value |
| `PATCH` | `/api/v1/projects/{id}/env/{env_id}` | Update & re-encrypt an environment variable |
| `DELETE` | `/api/v1/projects/{id}/env/{env_id}` | Delete an environment variable and flag redeploy drift |
| `GET` | `/api/v1/deployments/{id}` | Fetch deployment details, sequential number, and live endpoint state |
| `GET` | `/api/v1/deployments/{id}/events` | SSE stream for lifecycle status transitions and live `build_log` lines |
| `GET` | `/api/v1/deployments/{id}/logs` | Fetch persisted/buffered `build` logs or live container `runtime` logs |
| `POST` | `/api/v1/deployments/{id}/start` | Async health-checked start of a stopped container + Traefik cutover |
| `POST` | `/api/v1/deployments/{id}/restart` | Async health-checked container restart + Traefik cutover |
| `POST` | `/api/v1/deployments/{id}/stop` | Remove Traefik route, disconnect proxy, and stop container |
| `POST` | `/api/v1/deployments/{id}/redeploy` | Queue a fresh build from GitHub with zero-downtime cutover |
| `POST` | `/api/v1/deployments/{id}/rollback` | Zero-downtime rollback to a previous container (re-injecting env if changed) |
| `DELETE` | `/api/v1/deployments/{id}` | Destroy deployment container, image, Redis keys, route (if active) & network |

---

## Repository Layout

```text
mini-paas/
├── docker-compose.yaml                      # PostgreSQL 16 (5444), Redis 7 (6379), Traefik v3.8 (80)
├── engine/
│   ├── .env.example                         # Engine & worker environment template
│   ├── pyproject.toml                       # Python 3.13+ dependencies managed with uv
│   └── app/
│       ├── main.py                          # FastAPI entrypoint + lifespan sync_traefik_networks()
│       ├── api/
│       │   ├── deps.py                      # Better-Auth JWKS JWT verification & DB/Docker/Redis deps
│       │   └── v1/                          # projects.py, deployments.py, env_vars.py, containers.py
│       ├── clients/
│       │   ├── docker_engine.py             # Pre-flight Git checks, 5 stack Dockerfiles, Traefik YAML
│       │   └── traefik/dynamic/             # Bind-mounted Traefik route directory (.gitkeep)
│       ├── core/
│       │   ├── config.py                    # Pydantic settings, timeouts & domain config
│       │   └── crypto.py                    # AES-256-GCM encryption/decryption with AAD binding
│       ├── models/                          # SQLAlchemy models (user, project, deployments, env_var)
│       ├── services/                        # deployer.py, env_vars.py, events.py
│       └── workers/
│           └── worker.py                    # Unified clone -> BuildKit -> healthcheck -> cutover loop
└── web/
    ├── .env.example                         # Next.js, Drizzle & Better-Auth environment template
    ├── drizzle/                             # Versioned SQL migrations (0000–0009)
    └── src/
        ├── app/
        │   ├── globals.css                  # HeroUI v3 + sidebar theme tokens
        │   ├── auth/                        # Login & Signup pages
        │   └── (protected)/dashboard/
        │       ├── page.tsx                 # Overview KPIs, quick actions & recent activity feed
        │       └── projects/
        │           ├── page.tsx             # Searchable, filterable projects grid
        │           ├── new/                 # 2-step stack selector & pre-flight repo verification
        │           ├── [id]/page.tsx        # Project controls, history & one-click rollback
        │           ├── [id]/environment/    # Encrypted env vars + right-side HeroUI Drawer
        │           └── deployments/[deploymentId]/ # 5-stage pipeline & Build/Runtime logs console
        ├── hooks/                           # TanStack Query hooks + authenticated SSE log stream hook
        └── server/                          # Drizzle schema & Better-Auth server/client config
```

---

## Local Setup (Ubuntu Linux + gVisor)

### Prerequisites
- Linux host or Ubuntu Server VM with **Docker Engine**, **Docker BuildKit (`docker buildx`)**, and **gVisor (`runsc`)** registered in `/etc/docker/daemon.json`
- **Node.js 20+** and **`pnpm`** (for `web/`)
- **Python 3.13+** and **`uv`** (for `engine/` — `uv python install 3.13` installs Python 3.13 automatically)
- **`git`** installed on the host running `engine/`

### 1. Start Core Infrastructure
From the repository root, start PostgreSQL (`5444:5432`), Redis (`6379:6379`), and Traefik (`80:80`):

```bash
docker compose up -d
```

### 2. Configure Environment Files
Copy the example templates and fill in your secrets (never commit `.env` files):

```bash
cp web/.env.example web/.env
cp engine/.env.example engine/.env
```

- **`web/.env`** uses `postgresql://...` (for Drizzle / `postgres.js`) and points `NEXT_PUBLIC_API_BASE_URL` to `http://localhost:8000/api/v1`.
- **`engine/.env`** uses `postgresql+psycopg://...` (required by SQLAlchemy 2 + `psycopg` v3).
- *Split host/VM tip:* If you run `web/` on your host machine and `engine/` + Docker inside an Ubuntu VM, replace `localhost` / `127.0.0.1` with your VM's IP address and add your frontend URL to `CORS_ORIGINS` in `engine/.env`.

### 3. Run Database Migrations & Start `web/`

```bash
cd web
pnpm install
pnpm db:migrate
pnpm dev
```

### 4. Start the FastAPI Control Plane & Unified Worker
Open two terminals in `engine/`:

```bash
# Terminal 1 — FastAPI Control Plane
cd engine
uv sync
uv run uvicorn app.main:app --reload --host 0.0.0.0 --port 8000

# Terminal 2 — Unified Build, Health-Check & Cutover Worker
cd engine
uv run python -m app.workers.worker
```

Open `http://localhost:3000` to sign up and deploy a public GitHub repository. Live containers route automatically at `http://{project_id}.{BASE_DOMAIN}` (default `http://{project_id}.localhost`).

---

## Why Not Just Use Coolify?

For production workloads, established platforms like **Coolify** (or managed PaaS providers) are the right operational choice—they already ship multi-server SSH management, automated Let's Encrypt TLS, backups, and managed database services.

Mini-PaaS was built intentionally for two engineering goals:
1. **Building the primitives firsthand:** Implementing BuildKit subprocess streaming, health-gated zero-downtime cutovers, JWKS cross-service auth, and AES-256-GCM secret injection from scratch rather than treating PaaS orchestration as a black box.
2. **Hardening single-host untrusted execution:** Coolify assumes trusted operators (Compose/volume access maps to host privileges), whereas Mini-PaaS focuses on sandboxing app containers with **gVisor (`runsc`)**, `cap_drop=["ALL"]`, per-deployment network isolation, and a reverse proxy with zero Docker socket access.

---

## Known Trade-Offs & Roadmap (v2)

- **Move `start` / `restart` / `rollback` health monitors into Redis worker:** Currently `_complete_container_boot_and_cutover()` runs in a FastAPI daemon thread so it isn't blocked behind long image builds in the single-process worker; moving lifecycle monitors into a dedicated async worker pool will make mid-boot API restarts resilient.
- **Single-command Docker Compose packaging:** Containerizing `web` (`output: "standalone"` + one-shot `drizzle-kit migrate` service), `api`, and `worker` alongside `postgres`, `redis`, and `traefik`.
- **Custom domains & automatic TLS:** Adding Traefik ACME / Let's Encrypt certificate resolvers and custom domain mapping for public VPS deployments.
- **Interactive container shell:** Short-lived JWT-authenticated WebSocket bridge from `@xterm/xterm` to `docker exec /bin/sh`.
