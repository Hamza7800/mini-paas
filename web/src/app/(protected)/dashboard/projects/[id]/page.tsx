"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Container,
  GitBranch,
  Globe,
  History,
  Loader2,
  Rocket,
  Server,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { Button, Card, Chip, Spinner } from "@heroui/react";
import { useDeploymentEvents } from "@/hooks/use-deployment-events";
import {
  useNewDeployment,
  useProjectDeployments,
  useProjectDetail,
} from "@/hooks/use-project";
import { isDeploymentInProgress } from "@/lib/types";
import { useRouter } from "nextjs-toploader/app";

const statusMap: Record<
  string,
  {
    label: string;
    color: "success" | "warning" | "danger" | "accent" | "default";
    inProgress?: boolean;
  }
> = {
  running: { label: "Running", color: "success" },
  active: { label: "Live", color: "success" },
  queued: { label: "Queued", color: "warning", inProgress: true },
  cloning: { label: "Cloning Repo", color: "accent", inProgress: true },
  building: { label: "Building Image", color: "accent", inProgress: true },
  deploying: {
    label: "Booting / Health Check",
    color: "accent",
    inProgress: true,
  },
  failed: { label: "Failed", color: "danger" },
  crashed: { label: "Crashed", color: "danger" },
  canceled: { label: "Canceled", color: "default" },
  exited: { label: "Exited", color: "default" },
  stopped: { label: "Stopped", color: "default" },
};

function formatTimestamp(date: Date | string | null) {
  if (!date) return "—";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(date));
}

function formatRepoPath(url: string) {
  return url
    .replace(/^https?:\/\/(www\.)?github\.com\//, "")
    .replace(/\.git$/, "");
}

function shortId(id: string) {
  return `${id.slice(0, 8)}...${id.slice(-4)}`;
}

export default function ProjectDetails() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const {
    data: project,
    isLoading: isProjectLoading,
    error: projectError,
  } = useProjectDetail(id);
  const {
    data: deploymentsData,
    isLoading: isDeploymentsLoading,
    error: deploymentsError,
  } = useProjectDeployments(id);
  const newDep = useNewDeployment();

  const deploymentsList = Array.isArray(deploymentsData) ? deploymentsData : [];
  const inProgressDeployment = deploymentsList.find((d) =>
    isDeploymentInProgress(d.status)
  );
  const activeDeployment =
    deploymentsList.find((d) => d.isActive) ??
    (project?.activeDeploymentId
      ? deploymentsList.find((d) => d.id === project.activeDeploymentId)
      : undefined);

  // Subscribe to SSE for whichever deployment is currently building/booting
  const { liveMessage } = useDeploymentEvents(
    inProgressDeployment?.id,
    Boolean(inProgressDeployment)
  );

  if (isProjectLoading || isDeploymentsLoading) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 text-muted-foreground">
        <Loader2 className="h-7 w-7 animate-spin text-primary" />
        <p className="text-sm">Loading project & deployment history...</p>
      </div>
    );
  }

  const error = projectError ?? deploymentsError;
  if (error || !deploymentsData) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-12">
        <Card className="p-8 text-center space-y-4">
          <div className="mx-auto rounded-full bg-danger/10 p-3 w-fit text-danger">
            <XCircle className="h-6 w-6" />
          </div>
          <h2 className="text-lg font-semibold">Unable to load project</h2>
          <p className="text-sm text-muted-foreground">
            {error instanceof Error
              ? error.message
              : "Project deployments could not be retrieved."}
          </p>
          <Link href="/dashboard/projects">
            <Button variant="secondary">Back to Projects</Button>
          </Link>
        </Card>
      </div>
    );
  }

  const cleanSubdomain = project?.subdomain?.replace(/:80$/, "") ?? null;
  const liveUrl =
    activeDeployment && cleanSubdomain ? `http://${cleanSubdomain}` : null;

  return (
    <div className="w-full max-w-5xl mx-auto px-4 py-8 space-y-6">
      {/* Top Breadcrumb */}
      <Link
        href="/dashboard/projects"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Projects
      </Link>

      {/* Project Overview Header */}
      <Card className="p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-2xl font-bold tracking-tight">
                {project?.name ?? "Project"}
              </h1>
              {activeDeployment ? (
                <Chip size="sm" variant="soft" color="success">
                  <span className="flex items-center gap-1.5">
                    <span className="h-1.5 w-1.5 rounded-full bg-current" />
                    Live
                  </span>
                </Chip>
              ) : inProgressDeployment ? (
                <Chip size="sm" variant="soft" color="accent">
                  <span className="flex items-center gap-1.5">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    {statusMap[inProgressDeployment.status ?? "queued"]?.label ??
                      "Deploying"}
                  </span>
                </Chip>
              ) : null}
            </div>

            {project?.repoUrl && (
              <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                <a
                  href={project.repoUrl.replace(/\.git$/, "")}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 hover:text-primary transition-colors"
                >
                  <GitBranch className="h-3.5 w-3.5 shrink-0" />
                  <span>{formatRepoPath(project.repoUrl)}</span>
                  <ArrowUpRight className="h-3 w-3 shrink-0" />
                </a>
                <span className="inline-flex items-center gap-1 font-mono">
                  <Server className="h-3.5 w-3.5" />
                  Container Port: {project.internalPort}
                </span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {liveUrl && (
              <a href={liveUrl} target="_blank" rel="noreferrer">
                <Button variant="secondary" size="sm">
                  <Globe className="mr-1.5 h-4 w-4" />
                  Visit Live App
                  <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
                </Button>
              </a>
            )}

            <Button
              isDisabled={newDep.isPending || Boolean(inProgressDeployment)}
              size="sm"
              onClick={() => {
                newDep.mutate(
                  { projectId: id },
                  {
                    onSuccess: (created) => {
                      router.push(
                        `/dashboard/projects/deployments/${created.id}`
                      );
                    },
                  }
                );
              }}
            >
              {newDep.isPending ? (
                <Spinner color="warning" size="sm" />
              ) : (
                <Rocket className="mr-2 h-4 w-4" />
              )}
              {inProgressDeployment ? "Deploy in Progress..." : "New Deployment"}
            </Button>
          </div>
        </div>

        {/* Live Production Endpoint & Zero-Downtime Status Banner */}
        <div className="rounded-lg border bg-muted/20 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="rounded-md bg-primary/10 p-2 text-primary mt-0.5">
              {inProgressDeployment && activeDeployment ? (
                <ShieldCheck className="h-4 w-4" />
              ) : (
                <Globe className="h-4 w-4" />
              )}
            </div>
            <div className="space-y-0.5">
              {activeDeployment && liveUrl ? (
                <>
                  <p className="text-xs font-medium text-foreground">
                    Active Production Traffic:{" "}
                    <a
                      href={liveUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="font-mono text-primary hover:underline"
                    >
                      {liveUrl}
                    </a>{" "}
                    <span className="text-muted-foreground">
                      (Deployment{" "}
                      <span className="font-mono">
                        {activeDeployment.id.slice(0, 8)}
                      </span>
                      )
                    </span>
                  </p>
                  {inProgressDeployment ? (
                    <p className="text-xs text-muted-foreground">
                      Zero-downtime rollout active: new deployment{" "}
                      <Link
                        href={`/dashboard/projects/deployments/${inProgressDeployment.id}`}
                        className="font-mono text-primary hover:underline"
                      >
                        {inProgressDeployment.id.slice(0, 8)}
                      </Link>{" "}
                      is currently{" "}
                      <span className="font-medium text-foreground">
                        {statusMap[inProgressDeployment.status ?? "queued"]
                          ?.label ?? inProgressDeployment.status}
                      </span>
                      {liveMessage ? ` — ${liveMessage}` : ""}. Traffic switches
                      only after health checks pass.
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Container{" "}
                      <span className="font-mono">
                        {activeDeployment.containerName ?? "running"}
                      </span>{" "}
                      is healthy and serving incoming requests via Traefik.
                    </p>
                  )}
                </>
              ) : inProgressDeployment ? (
                <>
                  <p className="text-xs font-medium text-foreground flex items-center gap-1.5">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                    Initial deployment{" "}
                    <span className="font-mono">
                      {inProgressDeployment.id.slice(0, 8)}
                    </span>{" "}
                    is{" "}
                    {statusMap[inProgressDeployment.status ?? "queued"]?.label ??
                      inProgressDeployment.status}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {liveMessage ??
                      "Endpoint will activate automatically once the container finishes booting and passes health checks."}
                  </p>
                </>
              ) : (
                <p className="text-xs text-muted-foreground">
                  No active container is currently serving traffic. Trigger a
                  new deployment to bring this project live.
                </p>
              )}
            </div>
          </div>
        </div>
      </Card>

      {/* Deployments History Section */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <h2 className="text-lg font-semibold tracking-tight">
            Deployment History
          </h2>
          <Chip size="sm" variant="soft">
            {deploymentsList.length}
          </Chip>
        </div>

        {deploymentsList.length === 0 ? (
          <Card className="p-12 flex flex-col items-center justify-center text-center border-dashed">
            <div className="rounded-full bg-primary/10 p-3 mb-4 text-primary">
              <History className="h-6 w-6" />
            </div>
            <h3 className="text-lg font-semibold">No deployments yet</h3>
            <p className="text-sm text-muted-foreground max-w-sm mt-1">
              This project has not been deployed yet. Trigger a build to launch
              your container.
            </p>
          </Card>
        ) : (
          <div className="space-y-3">
            {deploymentsList.map((dep, index) => {
              const statusKey = dep.status ?? "queued";
              const isLiveDep = dep.isActive;
              const currentStatus = isLiveDep
                ? { label: "Live (Serving Traffic)", color: "success" as const }
                : (statusMap[statusKey] ?? {
                    label: statusKey,
                    color: "default" as const,
                  });

              return (
                <Link
                  key={dep.id}
                  href={`/dashboard/projects/deployments/${dep.id}`}
                  className="block group"
                >
                  <Card
                    className={`p-5 transition-all hover:border-primary/50 ${
                      isLiveDep ? "border-success/40" : ""
                    }`}
                  >
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                      {/* Left: Deployment ID & Status */}
                      <div className="space-y-2 min-w-0">
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <Chip
                            size="sm"
                            variant="soft"
                            color={currentStatus.color}
                          >
                            <span className="flex items-center gap-1.5">
                              {currentStatus.inProgress ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : isLiveDep ? (
                                <CheckCircle2 className="h-3 w-3" />
                              ) : null}
                              {currentStatus.label}
                            </span>
                          </Chip>

                          {index === 0 && (
                            <Chip size="sm" variant="secondary">
                              Latest
                            </Chip>
                          )}

                          <span className="font-mono text-sm font-semibold group-hover:text-primary transition-colors truncate">
                            {shortId(dep.id)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                          <span className="inline-flex items-center gap-1.5">
                            <Container className="h-3.5 w-3.5" />
                            {dep.containerName ??
                              (isDeploymentInProgress(dep.status)
                                ? "Preparing container..."
                                : "No container")}
                          </span>

                          <span className="inline-flex items-center gap-1.5 font-mono">
                            <Server className="h-3.5 w-3.5" />
                            Port: {dep.hostPort ?? project?.internalPort ?? 3000}
                          </span>
                        </div>
                      </div>

                      {/* Right: Timestamp & Inspect Link */}
                      <div className="flex items-center justify-between md:justify-end gap-4 pt-3 md:pt-0 border-t md:border-t-0 text-xs text-muted-foreground shrink-0">
                        <span className="inline-flex items-center gap-1.5">
                          <Clock className="h-3.5 w-3.5" />
                          {formatTimestamp(dep.createdAt)}
                        </span>

                        <span className="inline-flex items-center gap-1 font-medium text-foreground group-hover:text-primary transition-colors">
                          Inspect
                          <ArrowUpRight className="h-4 w-4" />
                        </span>
                      </div>
                    </div>
                  </Card>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
