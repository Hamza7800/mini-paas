"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Box,
  Check,
  Container,
  Database,
  GitBranch,
  Globe,
  Menu,
  Rocket,
  Server,
  ShieldCheck,
  Terminal,
  Webhook,
  X,
  Zap,
} from "lucide-react";
import { Button, Card, Chip } from "@heroui/react";
import { authClient } from "@/server/better-auth/auth-client";

const navLinks = [
  { label: "Features", href: "#features" },
  { label: "How it works", href: "#how-it-works" },
  { label: "Pricing", href: "#pricing" },
];

const FEATURES = [
  {
    icon: GitBranch,
    title: "Git Push to Deploy",
    description:
      "Connect your GitHub repository and deploy automatically on every push with isolated preview URLs per pull request.",
  },
  {
    icon: Container,
    title: "Docker & Nixpacks Native",
    description:
      "Bring your own Dockerfile or let our zero-config buildpack detect Next.js, Node, Python, Go, or Rust automatically.",
  },
  {
    icon: Database,
    title: "One-Click Databases",
    description:
      "Spin up managed Postgres, Redis, and MySQL instances alongside your apps with private internal networking.",
  },
  {
    icon: Globe,
    title: "Instant Custom Domains",
    description:
      "Point any domain or wildcard subdomain and get zero-downtime routing with auto-renewing Let's Encrypt TLS certificates.",
  },
  {
    icon: Terminal,
    title: "Live Build & Runtime Logs",
    description:
      "Stream real-time container stdout, build steps, and CPU/memory metrics directly in your browser.",
  },
  {
    icon: Webhook,
    title: "Webhooks & Rollbacks",
    description:
      "Trigger external workflows on deploy events and roll back to any previous immutable container image in one click.",
  },
];

const STEPS = [
  {
    step: "01",
    title: "Connect your repo",
    description:
      "Select a GitHub repository or provide a container image URI. Environment variables sync securely.",
  },
  {
    step: "02",
    title: "Automated container build",
    description:
      "We build your app inside an isolated rootless container with layer caching for sub-minute deploys.",
  },
  {
    step: "03",
    title: "Live on global edge",
    description:
      "Your service goes live on an HTTPS *.yourpaas.app URL with health checks and automatic restarts.",
  },
];

const plans = [
  {
    name: "Hobby",
    price: "$0",
    period: "/month",
    description: "For side projects, prototypes, and personal APIs.",
    features: [
      "Up to 3 active services",
      "512 MB RAM / 0.5 vCPU per container",
      "1 shared Postgres or Redis instance",
      "Automatic HTTPS & *.yourpaas.app domain",
      "Community support",
    ],
    cta: "Start for free",
    href: "/auth/signup",
    highlighted: false,
  },
  {
    name: "Pro",
    price: "$15",
    period: "/month",
    description: "For production apps, teams, and background workers.",
    features: [
      "Unlimited services & preview environments",
      "Up to 8 GB RAM / 4 vCPU scaling",
      "Dedicated Postgres, Redis & persistent volumes",
      "Unlimited custom domains & wildcard SSL",
      "30-day log retention & deploy webhooks",
    ],
    cta: "Deploy with Pro",
    href: "/auth/signup",
    highlighted: true,
  },
];

export default function LandingPage() {
  const { data, isPending } = authClient.useSession();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground selection:bg-primary/20">
      {/* Custom Responsive Navbar */}
      <header className="sticky top-0 z-50 w-full border-b border-border/60 bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          {/* Brand */}
          <Link
            href="/"
            className="flex items-center gap-2.5 font-bold text-lg"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Rocket className="h-5 w-5" />
            </div>
            <span>ShipDeck</span>
          </Link>

          {/* Desktop Navigation */}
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

          {/* Desktop Auth CTAs */}
          <div className="hidden md:flex items-center gap-3">
            {data?.user ? (
              <>
                <Link href="/dashboard">
                  <Button size="sm">Dashboard</Button>
                </Link>
              </>
            ) : (
              <>
                <Link href="/auth/login">
                  <Button variant="ghost" size="sm">
                    Log in
                  </Button>
                </Link>
                <Link href="/auth/signup">
                  <Button size="sm">
                    Get started
                    <ArrowRight className="ml-1.5 h-4 w-4" />
                  </Button>
                </Link>
              </>
            )}
          </div>

          {/* Mobile Hamburger Button */}
          <button
            type="button"
            aria-label="Toggle navigation menu"
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="inline-flex md:hidden items-center justify-center rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            {mobileMenuOpen ? (
              <X className="h-5 w-5" />
            ) : (
              <Menu className="h-5 w-5" />
            )}
          </button>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="border-t border-border/60 bg-background px-4 py-4 md:hidden">
            <nav className="flex flex-col gap-3">
              {navLinks.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-md px-2 py-1.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  {item.label}
                </a>
              ))}
              <div className="mt-2 flex flex-col gap-2 border-t border-border/60 pt-3">
                {data?.user ? (
                  <>
                    <Link href="/dashboard">
                      <Button size="sm">Dashboard</Button>
                    </Link>
                  </>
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
                      <Button className="w-full">Get started</Button>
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
        <section className="relative overflow-hidden border-b border-border/60 py-20 sm:py-28">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="mx-auto max-w-3xl text-center">
              <div className="mb-6 flex justify-center">
                <Chip
                  variant="soft"
                  color="accent"
                  className="px-3 py-1 text-xs font-medium"
                >
                  <Zap className="mr-1.5 inline h-3.5 w-3.5" />
                  Zero-config containers, databases &amp; preview URLs
                </Chip>
              </div>

              <h1 className="text-4xl font-extrabold tracking-tight sm:text-6xl">
                Push your code.{" "}
                <span className="text-primary">We run the infrastructure.</span>
              </h1>

              <p className="mt-6 text-base leading-relaxed text-muted-foreground sm:text-lg">
                Deploy full-stack apps, Docker containers, background workers,
                and managed Postgres databases from a single Git push—without
                touching Kubernetes or YAML.
              </p>

              <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <Link href="/auth/signup" className="w-full sm:w-auto">
                  <Button size="lg" className="w-full sm:w-auto">
                    Deploy your first app
                    <ArrowRight className="ml-2 h-4 w-4" />
                  </Button>
                </Link>
                <a href="#how-it-works" className="w-full sm:w-auto">
                  <Button
                    variant="secondary"
                    size="lg"
                    className="w-full sm:w-auto"
                  >
                    See how it works
                  </Button>
                </a>
              </div>
            </div>

            {/* Interactive Terminal / Deploy Preview Card */}
            <div className="mx-auto mt-14 max-w-3xl">
              <Card className="overflow-hidden border border-border/80 bg-zinc-950 text-zinc-100 shadow-2xl">
                <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-900/90 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span className="h-3 w-3 rounded-full bg-red-500/80" />
                    <span className="h-3 w-3 rounded-full bg-amber-500/80" />
                    <span className="h-3 w-3 rounded-full bg-emerald-500/80" />
                  </div>
                  <span className="font-mono text-xs text-zinc-400">
                    deploy — main@8f3c21a
                  </span>
                  <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] text-emerald-400">
                    LIVE
                  </span>
                </div>

                <Card.Content className="p-5 font-mono text-xs sm:text-sm leading-relaxed space-y-2">
                  <div className="text-zinc-400">$ git push origin main</div>
                  <div className="text-sky-400">
                    → Building container from Dockerfile (Node 22 Alpine)...
                  </div>
                  <div className="text-zinc-300">
                    ✓ Image built in 9.4s (sha256:8f41b2e)
                  </div>
                  <div className="text-zinc-300">
                    ✓ Connected private network to{" "}
                    <span className="text-amber-300">postgres-prod</span> &amp;{" "}
                    <span className="text-amber-300">redis-cache</span>
                  </div>
                  <div className="text-zinc-300">
                    ✓ Issued TLS certificate via Let&apos;s Encrypt
                  </div>
                  <div className="pt-2 text-emerald-400 font-semibold">
                    🚀 Live at https://shipyard.app
                  </div>
                </Card.Content>
              </Card>
            </div>
          </div>
        </section>

        {/* Features Grid */}
        <section
          id="features"
          className="border-t border-border/60 bg-muted/30 py-20 sm:py-24"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
                Everything your stack needs in one place
              </h2>
              <p className="mt-4 text-muted-foreground">
                Stop stitching together separate static hosts, container
                runners, and database providers.
              </p>
            </div>

            <div className="mt-14 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((feature) => {
                const Icon = feature.icon;
                return (
                  <Card key={feature.title} className="p-6">
                    <Card.Header className="flex flex-col items-start gap-3 p-0 pb-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <Icon className="h-5 w-5" />
                      </div>
                      <Card.Title className="text-lg font-semibold">
                        {feature.title}
                      </Card.Title>
                    </Card.Header>
                    <Card.Content className="p-0">
                      <Card.Description className="text-sm leading-relaxed">
                        {feature.description}
                      </Card.Description>
                    </Card.Content>
                  </Card>
                );
              })}
            </div>
          </div>
        </section>

        {/* Workflow Section */}
        <section
          id="workflow"
          className="border-t border-border/60 py-20 sm:py-24"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
                From local repo to production in 3 steps
              </h2>
              <p className="mt-4 text-muted-foreground">
                No Kubernetes YAML, no VPC plumbing, no manual reverse proxies.
              </p>
            </div>

            <div className="mt-14 grid gap-8 md:grid-cols-3">
              {STEPS.map((item) => (
                <div
                  key={item.step}
                  className="relative rounded-2xl border border-border/80 bg-background p-6"
                >
                  <span className="font-mono text-sm font-bold text-primary">
                    {item.step}
                  </span>
                  <h3 className="mt-3 text-xl font-semibold">{item.title}</h3>
                  <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
                    {item.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Simple Pricing Section */}
        <section
          id="pricing"
          className="border-t border-border/60 bg-muted/30 py-20 sm:py-24"
        >
          <div className="mx-auto max-w-5xl px-4 sm:px-6">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
                Simple, predictable pricing
              </h2>
              <p className="mt-4 text-muted-foreground">
                Start free for side projects and scale compute &amp; memory as
                your traffic grows.
              </p>
            </div>

            <div className="mt-14 grid gap-8 md:grid-cols-2">
              {/* Hobby Tier */}
              <Card className="flex flex-col justify-between p-8">
                <div>
                  <Card.Header className="p-0 pb-6">
                    <Card.Title className="text-xl font-bold">Hobby</Card.Title>
                    <Card.Description>
                      For personal projects, prototypes, and webhooks.
                    </Card.Description>
                    <div className="mt-4 flex items-baseline gap-1">
                      <span className="text-4xl font-extrabold">$0</span>
                      <span className="text-sm text-muted-foreground">
                        / month
                      </span>
                    </div>
                  </Card.Header>

                  <Card.Content className="p-0">
                    <ul className="space-y-3 text-sm">
                      {[
                        "Up to 3 active services",
                        "512 MB RAM / 0.5 vCPU per container",
                        "1 shared Postgres or Redis instance",
                        "Automatic SSL & preview URLs",
                      ].map((perk) => (
                        <li key={perk} className="flex items-center gap-2.5">
                          <Check className="h-4 w-4 text-primary shrink-0" />
                          <span>{perk}</span>
                        </li>
                      ))}
                    </ul>
                  </Card.Content>
                </div>

                <Card.Footer className="p-0 pt-8">
                  <Link href="/auth/signup" className="w-full">
                    <Button variant="secondary" className="w-full">
                      Get Started Free
                    </Button>
                  </Link>
                </Card.Footer>
              </Card>

              {/* Pro Tier */}
              <Card className="flex flex-col justify-between border-primary p-8 shadow-lg">
                <div>
                  <Card.Header className="p-0 pb-6">
                    <div className="flex items-center justify-between">
                      <Card.Title className="text-xl font-bold">Pro</Card.Title>
                      <Chip size="sm" color="accent" variant="soft">
                        Most Popular
                      </Chip>
                    </div>
                    <Card.Description>
                      For production workloads, teams, and stateful apps.
                    </Card.Description>
                    <div className="mt-4 flex items-baseline gap-1">
                      <span className="text-4xl font-extrabold">$20</span>
                      <span className="text-sm text-muted-foreground">
                        / month + usage
                      </span>
                    </div>
                  </Card.Header>

                  <Card.Content className="p-0">
                    <ul className="space-y-3 text-sm">
                      {[
                        "Unlimited services & preview environments",
                        "Up to 16 GB RAM / 8 vCPU per container",
                        "Dedicated Postgres & Redis with daily backups",
                        "Persistent volumes & private networking",
                        "30-day log retention & metrics",
                      ].map((perk) => (
                        <li key={perk} className="flex items-center gap-2.5">
                          <Check className="h-4 w-4 text-primary shrink-0" />
                          <span>{perk}</span>
                        </li>
                      ))}
                    </ul>
                  </Card.Content>
                </div>

                <Card.Footer className="p-0 pt-8">
                  <Link href="/auth/signup" className="w-full">
                    <Button className="w-full">
                      Start Pro Trial
                      <ArrowRight className="ml-1.5 h-4 w-4" />
                    </Button>
                  </Link>
                </Card.Footer>
              </Card>
            </div>
          </div>
        </section>

        {/* Bottom CTA */}
        <section className="border-t border-border/60 py-20">
          <div className="mx-auto max-w-4xl px-4 text-center sm:px-6">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Server className="h-6 w-6" />
            </div>
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
              Ready to ship your next service?
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-muted-foreground">
              Create an account in seconds and deploy your first repository or
              Docker container right away.
            </p>
            <div className="mt-8 flex justify-center">
              <Link href="/auth/signup">
                <Button size="lg">
                  Create Free Account
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
              </Link>
            </div>
          </div>
        </section>
      </main>
      <footer className="border-t border-border/60 py-10">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 text-sm text-muted-foreground sm:flex-row sm:px-6">
          <div className="flex items-center gap-2 font-semibold text-foreground">
            <Webhook className="h-4 w-4 text-primary" />
            <span>Shipyard</span>
          </div>
          <p>© {new Date().getFullYear()} Shipyard Inc. All rights reserved.</p>
        </div>
      </footer>
    </div>
  );
}
