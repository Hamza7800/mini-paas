"use client";

import { useProjects } from "@/hooks/use-project";
import {
  DeploymentStatus,
  formatStackLabel,
  isDeploymentInProgress,
} from "@/lib/types";
import { Button, Card, Chip, toast } from "@heroui/react";
import {
  ArrowUpRight,
  Clock,
  Copy,
  FolderGit2,
  GitBranch,
  Globe,
  Loader2,
  Plus,
  RotateCcwIcon,
  Server,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "nextjs-toploader/app";

const statusConfig: Record<
  DeploymentStatus,
  {
    label: string;
    color: "success" | "warning" | "danger" | "accent" | "default";
    pulse?: boolean;
  }
> = {
  active: { label: "Live", color: "success" },
  running: { label: "Live", color: "success" },
  queued: { label: "Queued", color: "warning", pulse: true },
  cloning: { label: "Cloning", color: "accent", pulse: true },
  building: { label: "Building", color: "accent", pulse: true },
  deploying: { label: "Booting", color: "accent", pulse: true },
  failed: { label: "Failed", color: "danger" },
  crashed: { label: "Crashed", color: "danger" },
  canceled: { label: "Canceled", color: "default" },
  exited: { label: "Stopped", color: "default" },
  stopped: { label: "Stopped", color: "default" },
};

function formatRepoPath(url: string) {
  return url
    .replace(/^https?:\/\/(www\.)?github\.com\//, "")
    .replace(/\.git$/, "");
}

function formatDate(date: Date | string) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(date));
}

const Projects = () => {
  const { data, isPending, refetch, isRefetching } = useProjects();
  const router = useRouter();
  const projects = data?.data ?? [];

  if (isPending) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 text-muted-foreground">
        <Loader2 className="h-7 w-7 animate-spin text-primary" />
        <p className="text-sm">Loading projects...</p>
      </div>
    );
  }

  return (
    <div className="w-full max-w-6xl mx-auto px-4 py-8 space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Projects</h1>
          <p className="text-sm text-muted-foreground">
            Manage your applications and monitor live rollouts
          </p>
        </div>
        <div className="flex gap-2 items-center">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              void refetch();
            }}
          >
            <RotateCcwIcon
              className={`mr-1.5 h-3.5 w-3.5 ${isRefetching ? "animate-spin" : ""}`}
            />
            Refresh
          </Button>
          <Button
            size="sm"
            onClick={() => {
              router.push("/dashboard/projects/new");
            }}
          >
            <Plus className="mr-1.5 h-4 w-4" />
            New Project
          </Button>
        </div>
      </div>

      {/* Empty State */}
      {projects.length === 0 ? (
        <Card className="p-12 flex flex-col items-center justify-center text-center border-dashed">
          <div className="rounded-full bg-primary/10 p-3 mb-4">
            <FolderGit2 className="h-7 w-7 text-primary" />
          </div>
          <h2 className="text-lg font-semibold">No projects yet</h2>
          <p className="text-sm text-muted-foreground max-w-sm mt-1 mb-5">
            Connect a GitHub repository to build and deploy your first
            application.
          </p>
          <Button
            onClick={() => {
              router.push("/dashboard/projects/new");
            }}
          >
            <Plus className="mr-2 h-4 w-4" />
            Create Project
          </Button>
        </Card>
      ) : (
        /* Projects Grid */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {projects.map((project) => {
            const isLive = Boolean(project.activeDeploymentId);
            const latestStatus = project.latestStatus ?? project.status;
            const hasNewerDeploy =
              Boolean(project.latestDeploymentId) &&
              project.latestDeploymentId !== project.activeDeploymentId;
            const newerInProgress =
              hasNewerDeploy && isDeploymentInProgress(latestStatus);

            const primaryBadge = isLive
              ? statusConfig.running
              : latestStatus && statusConfig[latestStatus]
                ? statusConfig[latestStatus]
                : { label: "Idle", color: "default" as const };

            const secondaryBadge =
              newerInProgress && latestStatus
                ? statusConfig[latestStatus]
                : null;

            const cleanSubdomain =
              project.subdomain?.replace(/:80$/, "") ?? null;
            const liveUrl =
              isLive && cleanSubdomain ? `http://${cleanSubdomain}` : null;

            return (
              <Card
                key={project.id}
                className="p-5 flex flex-col justify-between gap-4 hover:border-primary/40 transition-colors"
              >
                <Card.Header className="flex flex-row items-start justify-between gap-2 p-0">
                  <div className="min-w-0">
                    <Link
                      href={`/dashboard/projects/${project.id}`}
                      className="font-semibold text-base hover:text-primary transition-colors truncate block"
                    >
                      {project.name}
                    </Link>
                    <a
                      href={project.repoUrl.replace(/\.git$/, "")}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground mt-1 max-w-full"
                    >
                      <GitBranch className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">
                        {formatRepoPath(project.repoUrl)}
                      </span>
                    </a>
                  </div>

                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <Chip size="sm" variant="soft" color={primaryBadge.color}>
                      <span className="flex items-center gap-1.5">
                        <span
                          className={`h-1.5 w-1.5 rounded-full bg-current ${
                            primaryBadge.pulse ? "animate-ping" : ""
                          }`}
                        />
                        {primaryBadge.label}
                      </span>
                    </Chip>

                    {secondaryBadge && (
                      <Chip
                        size="sm"
                        variant="soft"
                        color={secondaryBadge.color}
                      >
                        <span className="flex items-center gap-1">
                          <Loader2 className="h-2.5 w-2.5 animate-spin" />
                          {secondaryBadge.label}
                        </span>
                      </Chip>
                    )}
                  </div>
                </Card.Header>

                <Card.Content className="p-0 space-y-2.5 text-xs text-muted-foreground">
                  <div className="flex items-center justify-between rounded-md bg-muted/40 px-3 py-2 gap-2">
                    <span className="flex items-center gap-1.5 shrink-0">
                      <Globe className="h-3.5 w-3.5" />
                      Status
                    </span>
                    {liveUrl ? (
                      <div className="flex items-center gap-2">
                        <a
                          href={liveUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                        >
                          Open App
                          <ArrowUpRight className="h-3 w-3 shrink-0" />
                        </a>
                        <button
                          type="button"
                          title="Copy live URL"
                          onClick={() => {
                            void navigator.clipboard.writeText(liveUrl);
                            toast("Live URL copied", { variant: "success" });
                          }}
                          className="text-muted-foreground hover:text-foreground transition-colors"
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                      </div>
                    ) : isDeploymentInProgress(latestStatus) ? (
                      <span className="text-foreground">Deploying...</span>
                    ) : (
                      <span>Offline</span>
                    )}
                  </div>

                  <div className="flex items-center justify-between px-1">
                    <span className="flex items-center gap-1.5">
                      <Server className="h-3.5 w-3.5" />
                      Stack & Port
                    </span>
                    <span className="font-mono text-foreground">
                      {formatStackLabel(project.stack)} · :{project.internalPort}
                    </span>
                  </div>
                </Card.Content>

                <Card.Footer className="flex items-center justify-between border-t p-0 pt-3 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" />
                    {formatDate(project.createdAt)}
                  </span>

                  <Link
                    href={`/dashboard/projects/${project.id}`}
                    className="font-medium text-foreground hover:text-primary transition-colors"
                  >
                    Manage →
                  </Link>
                </Card.Footer>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default Projects;
