import { auth } from "@/server/better-auth/auth";
import { db } from "@/server/db";
import { deployments, projects } from "@/server/db/schema";
import { Button, Card } from "@heroui/react";
import { desc, eq, inArray } from "drizzle-orm";
import {
  ActivityIcon,
  AlertTriangle,
  FolderGit2,
  Plus,
  Rocket,
} from "lucide-react";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";

const IN_PROGRESS_SET = new Set(["queued", "cloning", "building", "deploying"]);
const LIVE_SET = new Set(["running", "active"]);
const FAILED_SET = new Set(["failed", "crashed"]);

const Dashboard = async () => {
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  if (!session?.user) {
    redirect("/auth/login");
  }

  const userProjects = await db
    .select()
    .from(projects)
    .where(eq(projects.userId, session.user.id))
    .orderBy(desc(projects.createdAt));

  const projectIds = userProjects.map((p) => p.id);
  const userDeployments =
    projectIds.length > 0
      ? await db
          .select()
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

  return (
    <div className="w-full max-w-6xl mx-auto px-4 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Welcome back, {session.user.name}
          </h1>
          <p className="text-sm text-muted-foreground">
            Monitor your containers, active builds, and deployed repositories
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link
            href="/dashboard/projects"
            className="inline-flex items-center justify-center rounded-lg border px-4 py-2 text-sm font-medium hover:bg-muted/20 transition-colors"
          >
            All Projects
          </Link>

          <Link href="/dashboard/projects/new">
            <Button>
              <Plus className="mr-2 h-4 w-4" />
              Create Project
            </Button>
          </Link>
        </div>
      </div>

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
              Live Containers
            </span>
            <div className="rounded-lg bg-success/10 p-2 text-success">
              <ActivityIcon className="h-4 w-4" />
            </div>
          </div>
          <p className="text-3xl font-bold mt-3">{activeCount}</p>
          <p className="text-xs text-muted-foreground mt-1">
            Serving active traffic
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              In Build Queue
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
            Latest deploy failed or crashed
          </p>
        </Card>
      </div>
    </div>
  );
};

export default Dashboard;
