import { auth } from "@/server/better-auth/auth";
import { db } from "@/server/db";
import { deployments, projects } from "@/server/db/schema";
import { Button, Card, Chip } from "@heroui/react";
import { desc, eq, inArray } from "drizzle-orm";
import {
  ActivityIcon,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  FolderGit2,
  GitBranch,
  Globe,
  KeyRound,
  Loader2,
  Plus,
  Rocket,
  XCircle,
} from "lucide-react";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";

const IN_PROGRESS_SET = new Set(["queued", "cloning", "building", "deploying"]);
const LIVE_SET = new Set(["running", "active"]);
const FAILED_SET = new Set(["failed", "crashed"]);

const statusMeta: Record<
  string,
  {
    label: string;
    color: "success" | "warning" | "danger" | "accent" | "default";
    inProgress?: boolean;
  }
> = {
  running: { label: "Live", color: "success" },
  active: { label: "Live", color: "success" },
  queued: { label: "Queued", color: "warning", inProgress: true },
  cloning: { label: "Cloning", color: "accent", inProgress: true },
  building: { label: "Building", color: "accent", inProgress: true },
  deploying: { label: "Booting", color: "accent", inProgress: true },
  failed: { label: "Failed", color: "danger" },
  crashed: { label: "Crashed", color: "danger" },
  canceled: { label: "Canceled", color: "default" },
  exited: { label: "Stopped", color: "default" },
  stopped: { label: "Stopped", color: "default" },
};

function formatRepoSlug(url: string) {
  return url
    .replace(/^https?:\/\/(www\.)?github\.com\//, "")
    .replace(/\.git$/, "");
}

function formatShortDate(date: Date | string | null) {
  if (!date) return "—";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(date));
}

const Dashboard = async () => {
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  if (!session?.user) {
    redirect("/auth/login");
  }

  // Select core columns explicitly so overview works cleanly even before running pending migrations
  const userProjects = await db
    .select({
      id: projects.id,
      name: projects.name,
      repoUrl: projects.repoUrl,
      internalPort: projects.internalPort,
      subdomain: projects.subdomain,
      activeDeploymentId: projects.activeDeploymentId,
      createdAt: projects.createdAt,
    })
    .from(projects)
    .where(eq(projects.userId, session.user.id))
    .orderBy(desc(projects.createdAt));

  const projectIds = userProjects.map((p) => p.id);
  const projectMap = new Map(userProjects.map((p) => [p.id, p]));

  const userDeployments =
    projectIds.length > 0
      ? await db
          .select({
            id: deployments.id,
            projectId: deployments.projectId,
            status: deployments.status,
            createdAt: deployments.createdAt,
          })
          .from(deployments)
          .where(inArray(deployments.projectId, projectIds))
          .orderBy(desc(deployments.createdAt))
      : [];

  const deploymentsByProject = new Map<string, typeof userDeployments>();
  for (const dep of userDeployments) {
    if (!dep.projectId) continue;
    const list = deploymentsByProject.get(dep.projectId) ?? [];
    list.push(dep);
    deploymentsByProject.set(dep.projectId, list);
  }

  const totalProjects = userProjects.length;
  let activeCount = 0;
  let buildingCount = 0;
  let failedCount = 0;

  for (const dep of userDeployments) {
    if (dep.status && IN_PROGRESS_SET.has(dep.status)) {
      buildingCount += 1;
    }
  }

  for (const proj of userProjects) {
    const projDeps = deploymentsByProject.get(proj.id) ?? [];
    const hasLive = projDeps.some(
      (d) =>
        (proj.activeDeploymentId &&
          d.id === proj.activeDeploymentId &&
          d.status &&
          LIVE_SET.has(d.status)) ||
        (d.status && LIVE_SET.has(d.status))
    );
    if (hasLive) {
      activeCount += 1;
    }

    const latest = projDeps[0];
    if (latest?.status && FAILED_SET.has(latest.status)) {
      failedCount += 1;
    }
  }

  const recentProjects = userProjects.slice(0, 4);
  const recentDeployments = userDeployments.slice(0, 6);

  return (
    <div className="w-full max-w-6xl mx-auto px-4 py-8 space-y-8">
      {/* Welcome Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Welcome back, {session.user.name}
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Manage isolated container deployments, encrypted environment
            secrets, and zero-downtime rollouts
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Link href="/dashboard/projects">
            <Button variant="secondary" size="sm">
              All Projects
            </Button>
          </Link>

          <Link href="/dashboard/projects/new">
            <Button size="sm">
              <Plus className="mr-1.5 h-4 w-4" />
              New Project
            </Button>
          </Link>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Total Projects
            </span>
            <div className="rounded-lg bg-primary/10 p-2 text-primary">
              <FolderGit2 className="h-4 w-4" />
            </div>
          </div>
          <p className="text-3xl font-bold mt-3">{totalProjects}</p>
          <p className="text-xs text-muted-foreground mt-1">
            Connected repositories
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Live Applications
            </span>
            <div className="rounded-lg bg-success/10 p-2 text-success">
              <ActivityIcon className="h-4 w-4" />
            </div>
          </div>
          <p className="text-3xl font-bold mt-3">{activeCount}</p>
          <p className="text-xs text-muted-foreground mt-1">
            Healthy & serving traffic
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Active Rollouts
            </span>
            <div className="rounded-lg bg-warning/10 p-2 text-warning">
              <Rocket className="h-4 w-4" />
            </div>
          </div>
          <p className="text-3xl font-bold mt-3">{buildingCount}</p>
          <p className="text-xs text-muted-foreground mt-1">
            Queued, building, or booting
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Needs Attention
            </span>
            <div className="rounded-lg bg-danger/10 p-2 text-danger">
              <AlertTriangle className="h-4 w-4" />
            </div>
          </div>
          <p className="text-3xl font-bold mt-3">{failedCount}</p>
          <p className="text-xs text-muted-foreground mt-1">
            Latest build failed or crashed
          </p>
        </Card>
      </div>

      {/* Main Content Split */}
      {totalProjects === 0 ? (
        <Card className="p-12 flex flex-col items-center justify-center text-center border-dashed">
          <div className="rounded-full bg-primary/10 p-3.5 mb-4 text-primary">
            <Rocket className="h-7 w-7" />
          </div>
          <h2 className="text-lg font-semibold">Deploy your first project</h2>
          <p className="text-sm text-muted-foreground max-w-md mt-1 mb-6">
            Select Next.js, React, NestJS, Node.js, or Python, connect a public
            GitHub repository, and watch real-time build logs as Mini-PaaS
            launches your container with zero downtime.
          </p>
          <Link href="/dashboard/projects/new">
            <Button>
              <Plus className="mr-2 h-4 w-4" />
              Create Your First Project
            </Button>
          </Link>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          {/* Recent Projects Column */}
          <div className="lg:col-span-3 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold tracking-tight">
                Your Projects
              </h2>
              <Link
                href="/dashboard/projects"
                className="text-xs font-medium text-primary hover:underline"
              >
                View all ({totalProjects}) →
              </Link>
            </div>

            <div className="space-y-3">
              {recentProjects.map((proj) => {
                const projDeps = deploymentsByProject.get(proj.id) ?? [];
                const activeDep = projDeps.find(
                  (d) =>
                    (proj.activeDeploymentId &&
                      d.id === proj.activeDeploymentId &&
                      d.status &&
                      LIVE_SET.has(d.status)) ||
                    (d.status && LIVE_SET.has(d.status))
                );
                const latestDep = projDeps[0];
                const statusKey = activeDep
                  ? "running"
                  : (latestDep?.status ?? "stopped");
                const badge = statusMeta[statusKey] ?? {
                  label: statusKey,
                  color: "default" as const,
                };
                const cleanSub = proj.subdomain?.replace(/:80$/, "") ?? null;
                const liveUrl =
                  activeDep && cleanSub ? `http://${cleanSub}` : null;

                return (
                  <Card
                    key={proj.id}
                    className="p-4 hover:border-primary/40 transition-colors"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2.5">
                          <Link
                            href={`/dashboard/projects/${proj.id}`}
                            className="font-semibold text-sm hover:text-primary transition-colors truncate"
                          >
                            {proj.name}
                          </Link>
                          <Chip size="sm" variant="soft" color={badge.color}>
                            <span className="flex items-center gap-1">
                              {badge.inProgress ? (
                                <Loader2 className="h-2.5 w-2.5 animate-spin" />
                              ) : activeDep ? (
                                <span className="h-1.5 w-1.5 rounded-full bg-current" />
                              ) : null}
                              {badge.label}
                            </span>
                          </Chip>
                        </div>

                        <div className="flex items-center gap-3 text-xs text-muted-foreground">
                          <span className="inline-flex items-center gap-1 truncate">
                            <GitBranch className="h-3 w-3 shrink-0" />
                            {formatRepoSlug(proj.repoUrl)}
                          </span>
                          <span className="font-mono">
                            :{proj.internalPort}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 text-xs">
                        {liveUrl && (
                          <a
                            href={liveUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 font-medium text-primary hover:bg-primary/5 transition-colors"
                          >
                            <Globe className="h-3 w-3" />
                            Open
                            <ArrowUpRight className="h-3 w-3" />
                          </a>
                        )}
                        <Link
                          href={`/dashboard/projects/${proj.id}/environment`}
                          className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 font-medium text-muted-foreground hover:text-foreground hover:bg-muted/30 transition-colors"
                        >
                          <KeyRound className="h-3 w-3" />
                          Env
                        </Link>
                        <Link
                          href={`/dashboard/projects/${proj.id}`}
                          className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 font-medium text-foreground hover:border-primary/40 transition-colors"
                        >
                          Manage →
                        </Link>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          </div>

          {/* Recent Deployments Activity Feed */}
          <div className="lg:col-span-2 space-y-3">
            <h2 className="text-base font-semibold tracking-tight">
              Recent Activity
            </h2>

            <Card className="divide-y p-0 overflow-hidden">
              {recentDeployments.length === 0 ? (
                <div className="p-8 text-center text-xs text-muted-foreground">
                  No deployments recorded yet.
                </div>
              ) : (
                recentDeployments.map((dep) => {
                  const proj = dep.projectId
                    ? projectMap.get(dep.projectId)
                    : undefined;
                  const projDeps = dep.projectId
                    ? (deploymentsByProject.get(dep.projectId) ?? [])
                    : [];
                  const idx = projDeps.findIndex((d) => d.id === dep.id);
                  const depNum = idx >= 0 ? projDeps.length - idx : 1;
                  const isLiveDep =
                    Boolean(proj?.activeDeploymentId === dep.id) &&
                    Boolean(dep.status && LIVE_SET.has(dep.status));

                  const statusKey = dep.status ?? "queued";
                  const meta = isLiveDep
                    ? { label: "Live", color: "success" as const }
                    : (statusMeta[statusKey] ?? {
                        label: statusKey,
                        color: "default" as const,
                      });

                  return (
                    <Link
                      key={dep.id}
                      href={`/dashboard/projects/deployments/${dep.id}`}
                      className="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-muted/20 transition-colors group"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-foreground group-hover:text-primary transition-colors truncate">
                            {proj?.name ?? "Project"} · #{depNum}
                          </span>
                          <Chip size="sm" variant="soft" color={meta.color}>
                            <span className="flex items-center gap-1">
                              {meta.inProgress ? (
                                <Loader2 className="h-2.5 w-2.5 animate-spin" />
                              ) : isLiveDep ? (
                                <CheckCircle2 className="h-2.5 w-2.5" />
                              ) : statusKey === "failed" ||
                                statusKey === "crashed" ? (
                                <XCircle className="h-2.5 w-2.5" />
                              ) : null}
                              {meta.label}
                            </span>
                          </Chip>
                        </div>
                        <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {formatShortDate(dep.createdAt)}
                        </p>
                      </div>

                      <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground group-hover:text-primary transition-colors shrink-0" />
                    </Link>
                  );
                })
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
};

export default Dashboard;
