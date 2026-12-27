"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  Container,
  GitBranch,
  KeyRound,
  Layers,
  Menu,
  RefreshCw,
  Rocket,
  Shield,
  Terminal,
  X,
} from "lucide-react";
import { Button, Card, Chip } from "@heroui/react";
import { authClient } from "@/server/better-auth/auth-client";

const navLinks = [
  { label: "Features", href: "#features" },
  { label: "How It Works", href: "#how-it-works" },
  { label: "Security", href: "#security" },
];

const FEATURES = [
  {
    icon: Layers,
    title: "5 Stacks + Custom Dockerfiles",
    description:
      "Pre-flight Git verification for Next.js, React, NestJS, Node.js, and Python—generating hardened non-root multi-stage Dockerfiles or honoring your own.",
  },
  {
    icon: Shield,
    title: "gVisor (runsc) Sandboxing",
    description:
      "Every container runs inside Google's gVisor user-space kernel with cap_drop=ALL, strict CPU/RAM/PID limits, and its own isolated bridge network.",
  },
  {
    icon: GitBranch,
    title: "Zero-Socket Traefik v3 Routing",
    description:
      "Traefik runs strictly on the File Provider with atomic YAML swaps—never mounting /var/run/docker.sock into the edge reverse proxy.",
  },
  {
    icon: RefreshCw,
    title: "Zero-Downtime Cutover & Rollback",
    description:
      "New deployments pass internal TCP/HTTP health probes before traffic switches. Stopped containers stay ready on disk for one-click rollback.",
  },
  {
    icon: KeyRound,
    title: "AES-256-GCM Encrypted Secrets",
    description:
      "Environment variables are encrypted at rest with per-write nonces and project:key AAD binding, decrypted in memory at container boot, and redacted from build logs.",
  },
  {
    icon: Terminal,
    title: "Live Build & Runtime Logs",
    description:
      "Watch Docker BuildKit output stream line-by-line over authenticated Redis Stream SSE and inspect live container stdout/stderr in a two-tab console.",
  },
];

const STEPS = [
  {
    step: "01",
    title: "Select Stack & Verify Repo",
    description:
      "Choose Next.js, React, NestJS, Node.js, or Python and paste a public GitHub URL. Mini-PaaS runs an instant blobless Git check before queuing a build.",
  },
  {
    step: "02",
    title: "BuildKit Build & gVisor Boot",
    description:
      "A unified Python worker builds a multi-stage image via BuildKit, boots the container in gVisor on a dedicated bridge network, and polls health checks.",
  },
  {
    step: "03",
    title: "Atomic Zero-Downtime Cutover",
    description:
      "Once healthy, Traefik attaches to the new network, swaps the route YAML atomically via os.replace(), and cleanly retires the previous version.",
  },
];

const SECURITY_PILLARS = [
  "gVisor (runsc) syscall interception per container",
  "No /var/run/docker.sock mounted on Traefik v3.8",
  "Dedicated bridge network per deployment (minipaas-deploy-*)",
  "All Linux capabilities dropped (cap_drop=ALL + no-new-privileges)",
  "512 MB memory, 0.5 CPU, and 100 PID hard limits",
  "AES-256-GCM secret encryption with AAD tamper protection",
  "Better-Auth EdDSA/RS256 JWT verification via Postgres JWKS",
];

export default function LandingPage() {
  const { data } = authClient.useSession();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      {/* Navbar */}
      <header className="sticky top-0 z-50 w-full border-b border-border/60 bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link
            href="/"
            className="flex items-center gap-2.5 font-bold text-lg tracking-tight"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-surface-secondary text-foreground">
              <Container className="h-5 w-5" />
            </div>
            <span>Mini-PaaS</span>
          </Link>

          <nav className="hidden md:flex items-center gap-8">
            {navLinks.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="hidden md:flex items-center gap-3">
            {data?.user ? (
              <Link href="/dashboard">
                <Button size="sm">
                  Go to Dashboard
                  <ArrowRight className="ml-1.5 h-4 w-4" />
                </Button>
              </Link>
            ) : (
              <>
                <Link href="/auth/login">
                  <Button variant="secondary" size="sm">
                    Log in
                  </Button>
                </Link>
                <Link href="/auth/signup">
                  <Button size="sm">
                    Get Started
                    <ArrowRight className="ml-1.5 h-4 w-4" />
                  </Button>
                </Link>
              </>
            )}
          </div>

          <button
            type="button"
            aria-label="Toggle navigation menu"
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="inline-flex md:hidden items-center justify-center rounded-lg p-2 text-muted-foreground hover:bg-surface-secondary hover:text-foreground"
          >
            {mobileMenuOpen ? (
              <X className="h-5 w-5" />
            ) : (
              <Menu className="h-5 w-5" />
            )}
          </button>
        </div>

        {mobileMenuOpen && (
          <div className="border-t border-border/60 bg-background px-4 py-4 md:hidden">
            <nav className="flex flex-col gap-3">
              {navLinks.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-md px-2 py-1.5 text-sm font-medium text-muted-foreground hover:bg-surface-secondary hover:text-foreground"
                >
                  {item.label}
                </a>
              ))}
              <div className="mt-2 flex flex-col gap-2 border-t border-border/60 pt-3">
                {data?.user ? (
                  <Link href="/dashboard">
                    <Button size="sm" className="w-full">
                      Go to Dashboard
                    </Button>
                  </Link>
                ) : (
                  <>
                    <Link
                      href="/auth/login"
                      onClick={() => setMobileMenuOpen(false)}
                    >
                      <Button variant="secondary" className="w-full">
                        Log in
                      </Button>
                    </Link>
                    <Link
                      href="/auth/signup"
                      onClick={() => setMobileMenuOpen(false)}
                    >
                      <Button className="w-full">Get Started</Button>
                    </Link>
                  </>
                )}
              </div>
            </nav>
          </div>
        )}
      </header>

      <main className="flex-1">
        {/* Hero Section */}
        <section className="relative overflow-hidden border-b border-border/60 py-20 sm:py-26">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="mx-auto max-w-3xl text-center">
              <div className="mb-6 flex justify-center">
                <Chip variant="soft" color="success" className="px-3 py-1 text-xs">
                  gVisor Sandboxed · Traefik v3 File Provider · Zero-Downtime Cutovers
                </Chip>
              </div>

              <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">
                Self-hosted container deployments,{" "}
                <span className="underline decoration-border underline-offset-8">
                  engineered from scratch.
                </span>
              </h1>

              <p className="mt-6 text-sm leading-relaxed text-muted-foreground sm:text-base">
                Turn public GitHub repositories into isolated, health-checked
                containers with live BuildKit SSE logs, AES-256-GCM encrypted
                secrets, one-click rollbacks, and zero-socket Traefik dynamic
                routing.
              </p>

              <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <Link
                  href={data?.user ? "/dashboard/projects/new" : "/auth/signup"}
                  className="w-full sm:w-auto"
                >
                  <Button size="lg" className="w-full sm:w-auto">
                    <Rocket className="mr-2 h-4 w-4" />
                    {data?.user ? "Deploy a Project" : "Deploy Your First App"}
                  </Button>
                </Link>
                <a href="#how-it-works" className="w-full sm:w-auto">
                  <Button
                    variant="secondary"
                    size="lg"
                    className="w-full sm:w-auto"
                  >
                    Explore Architecture
                  </Button>
                </a>
              </div>
            </div>

            {/* Realistic Mini-PaaS Build & Cutover Console Preview */}
            <div className="mx-auto mt-14 max-w-3xl">
              <Card className="overflow-hidden border border-zinc-800 bg-zinc-950 text-zinc-100 shadow-2xl p-0">
                <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-900/90 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span className="h-3 w-3 rounded-full bg-red-500/80" />
                    <span className="h-3 w-3 rounded-full bg-amber-500/80" />
                    <span className="h-3 w-3 rounded-full bg-emerald-500/80" />
                  </div>
                  <span className="font-mono text-xs text-zinc-400">
                    minipaas.worker — Deployment #2 (nextjs)
                  </span>
                  <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] text-emerald-400">
                    LIVE
                  </span>
                </div>

                <div className="p-5 font-mono text-xs leading-relaxed space-y-2">
                  <div className="text-sky-400 font-semibold">
                    [14:02:11] ▶ Stage 1/4: Cloning public repository (nextjs)...
                  </div>
                  <div className="text-emerald-400">
                    [14:02:13] ✓ Repository cloned &amp; verified against Next.js stack.
                  </div>
                  <div className="text-sky-400 font-semibold">
                    [14:02:14] ▶ Stage 2/4: Building multi-stage image via Docker BuildKit...
                  </div>
                  <div className="text-zinc-300">
                    [14:02:48] ✓ Image built and sandboxed container started (runtime=runsc, cap_drop=ALL).
                  </div>
                  <div className="text-sky-400 font-semibold">
                    [14:02:49] ▶ Stage 3/4: Waiting for internal port 3000 health probes...
                  </div>
                  <div className="text-emerald-400">
                    [14:02:56] ✓ Health checks passed!
                  </div>
                  <div className="text-sky-400 font-semibold">
                    [14:02:56] ▶ Stage 4/4: Atomic Traefik YAML swap &amp; retiring Deployment #1...
                  </div>
                  <div className="pt-1 text-emerald-400 font-semibold">
                    [14:02:58] ✓ Deployment #2 is LIVE with zero downtime.
                  </div>
                </div>
              </Card>
            </div>
          </div>
        </section>

        {/* Core Features Grid */}
        <section
          id="features"
          className="border-b border-border/60 bg-surface-secondary/50 py-20"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="text-3xl font-bold tracking-tight">
                Core Platform Capabilities
              </h2>
              <p className="mt-3 text-sm text-muted-foreground">
                Built on Next.js 16, FastAPI, PostgreSQL, Redis Streams, Docker
                BuildKit, gVisor, and Traefik v3.
              </p>
            </div>

            <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((feature) => {
                const Icon = feature.icon;
                return (
                  <Card key={feature.title} className="p-6">
                    <Card.Header className="flex flex-col items-start gap-3 p-0 pb-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-surface-secondary text-foreground">
                        <Icon className="h-5 w-5" />
                      </div>
                      <Card.Title className="text-base font-semibold">
                        {feature.title}
                      </Card.Title>
                    </Card.Header>
                    <Card.Content className="p-0">
                      <Card.Description className="text-xs leading-relaxed text-muted-foreground">
                        {feature.description}
                      </Card.Description>
                    </Card.Content>
                  </Card>
                );
              })}
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section
          id="how-it-works"
          className="border-b border-border/60 py-20"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="text-3xl font-bold tracking-tight">
                How a Deployment Flows
              </h2>
              <p className="mt-3 text-sm text-muted-foreground">
                Health-gated blue/green cutovers ensure a broken build or
                crashing boot never takes down your live application.
              </p>
            </div>

            <div className="mt-12 grid gap-6 md:grid-cols-3">
              {STEPS.map((item) => (
                <Card key={item.step} className="p-6 space-y-2">
                  <span className="font-mono text-xs font-bold text-muted-foreground">
                    STEP {item.step}
                  </span>
                  <h3 className="text-base font-semibold">{item.title}</h3>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {item.description}
                  </p>
                </Card>
              ))}
            </div>
          </div>
        </section>

        {/* Security & Defense-in-Depth Section */}
        <section
          id="security"
          className="bg-surface-secondary/50 py-20"
        >
          <div className="mx-auto max-w-4xl px-4 sm:px-6">
            <Card className="p-8 space-y-6">
              <div className="space-y-2">
                <Chip size="sm" variant="soft" color="accent">
                  Defense-in-Depth Sandbox
                </Chip>
                <h2 className="text-2xl font-bold tracking-tight">
                  Hardened Single-Host Isolation Model
                </h2>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Unlike basic Docker wrappers that expose the Docker daemon
                  socket to the reverse proxy and share a single flat bridge
                  network, Mini-PaaS isolates every layer of execution:
                </p>
              </div>

              <ul className="grid gap-3 sm:grid-cols-2 text-xs">
                {SECURITY_PILLARS.map((pillar) => (
                  <li key={pillar} className="flex items-start gap-2.5">
                    <Check className="h-4 w-4 text-success shrink-0 mt-0.5" />
                    <span className="text-foreground">{pillar}</span>
                  </li>
                ))}
              </ul>

              <div className="pt-2 flex flex-wrap items-center gap-3">
                <Link href={data?.user ? "/dashboard" : "/auth/signup"}>
                  <Button>
                    {data?.user ? "Open Dashboard" : "Try Mini-PaaS"}
                    <ArrowRight className="ml-1.5 h-4 w-4" />
                  </Button>
                </Link>
              </div>
            </Card>
          </div>
        </section>
      </main>

      <footer className="border-t border-border/60 py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 text-xs text-muted-foreground sm:flex-row sm:px-6">
          <div className="flex items-center gap-2 font-semibold text-foreground">
            <Container className="h-4 w-4" />
            <span>Mini-PaaS</span>
          </div>
          <p>
            Self-hosted container PaaS · Next.js 16 · FastAPI · gVisor ·
            Traefik v3
          </p>
        </div>
      </footer>
    </div>
  );
}
