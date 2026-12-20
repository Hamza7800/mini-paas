"use client";

import { useDeploymentEvents } from "@/hooks/use-deployment-events";
import { useDeploymentDetails } from "@/hooks/use-project";
import { DeploymentStatus, isDeploymentInProgress } from "@/lib/types";
import { Button, Card, Chip } from "@heroui/react";
import {
  ArrowLeft,
  ArrowUpRight,
  Box,
  CheckCircle2,
  Circle,
  Container,
  GitBranch,
  Globe,
  Layers,
  Loader2,
  Server,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";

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
    label: "Booting & Health Check",
    color: "accent",
    inProgress: true,
  },
  failed: { label: "Failed", color: "danger" },
  crashed: { label: "Crashed", color: "danger" },
  canceled: { label: "Canceled", color: "default" },
  exited: { label: "Exited", color: "default" },
  stopped: { label: "Stopped (Retired)", color: "default" },
};

const PIPELINE_STEPS: {
  key: DeploymentStatus;
  title: string;
  subtitle: string;
}[] = [
  { key: "queued", title: "Queued", subtitle: "Waiting for build worker" },
  { key: "cloning", title: "Cloning", subtitle: "Fetching GitHub repo" },
  { key: "building", title: "Building", subtitle: "Docker BuildKit image" },
  {
    key: "deploying",
    title: "Booting & Health Check",
    subtitle: "gVisor boot (up to 15m)",
  },
  { key: "running", title: "Live", subtitle: "Traefik zero-downtime cutover" },
];

function getStepIndex(status: DeploymentStatus): number {
  switch (status) {
    case "queued":
      return 0;
    case "cloning":
      return 1;
    case "building":
      return 2;
    case "deploying":
      return 3;
    case "running":
    case "active":
    case "stopped":
      return 4;
    default:
      return -1;
  }
}

function formatRepoSlug(url: string) {
  return url
    .replace(/^https?:\/\/(www\.)?github\.com\//, "")
    .replace(/\.git$/, "");
}

const DeploymentsDetails = () => {
  const { deploymentId } = useParams<{ deploymentId: string }>();
  const { data, isLoading, error } = useDeploymentDetails(deploymentId);

  const inProgress = isDeploymentInProgress(data?.status);
  const { liveMessage } = useDeploymentEvents(deploymentId, inProgress);

  if (isLoading) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 text-muted-foreground">
        <Loader2 className="h-7 w-7 animate-spin text-primary" />
        <p className="text-sm">Fetching live container details...</p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-12">
        <Card className="p-8 text-center space-y-4">
          <div className="mx-auto rounded-full bg-danger/10 p-3 w-fit text-danger">
            <XCircle className="h-6 w-6" />
          </div>
          <h2 className="text-lg font-semibold">Unable to load deployment</h2>
          <p className="text-sm text-muted-foreground">
            {error instanceof Error
              ? error.message
              : "Deployment details could not be retrieved."}
          </p>
          <Link href="/dashboard/projects">
            <Button variant="secondary">Back to Projects</Button>
          </Link>
        </Card>
      </div>
    );
  }

  const isLive = data.is_active;
  const currentStatus = isLive
    ? { label: "Live (Serving Traffic)", color: "success" as const }
    : (statusMap[data.status] ?? {
        label: data.status,
        color: "default" as const,
      });

  const stepIndex = getStepIndex(data.status);
  const isFailed = data.status === "failed" || data.status === "crashed";
  const hasOtherLiveDeployment =
    !isLive &&
    Boolean(data.active_deployment_id) &&
    data.active_deployment_id !== data.id &&
    Boolean(data.project_live_url);

  return (
    <div className="w-full max-w-5xl mx-auto px-4 py-8 space-y-6">
      <div>
        <Link
          href={`/dashboard/projects/${data.project_id}`}
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to {data.project_name || "Project"}
        </Link>
      </div>

      {/* Header Card */}
      <Card className="p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-2xl font-bold tracking-tight truncate">
                {data.project_name || "Deployment"}
              </h1>
              <Chip size="sm" variant="soft" color={currentStatus.color}>
                <span className="flex items-center gap-1.5">
                  {currentStatus.inProgress ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : isLive ? (
                    <CheckCircle2 className="h-3 w-3" />
                  ) : null}
                  {currentStatus.label}
                </span>
              </Chip>
            </div>

            {data.repo_url && (
              <a
                href={data.repo_url.replace(/\.git$/, "")}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-primary transition-colors"
              >
                <GitBranch className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{formatRepoSlug(data.repo_url)}</span>
                <ArrowUpRight className="h-3 w-3 shrink-0" />
              </a>
            )}
          </div>

          {isLive && data.live_url && (
            <a
              href={data.live_url}
              target="_blank"
              rel="noreferrer"
              className="shrink-0"
            >
              <Button>
                <Globe className="mr-2 h-4 w-4" />
                Visit Live App
                <ArrowUpRight className="ml-1.5 h-4 w-4" />
              </Button>
            </a>
          )}
        </div>

        {/* Live Lifecycle Stepper */}
        <div className="pt-2 border-t">
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 pt-3">
            {PIPELINE_STEPS.map((step, idx) => {
              const isCompleted =
                !isFailed &&
                (stepIndex > idx ||
                  (idx === 4 &&
                    (data.status === "running" ||
                      data.status === "active" ||
                      data.status === "stopped")));
              const isCurrent = !isFailed && stepIndex === idx && !isCompleted;

              return (
                <div
                  key={step.key}
                  className={`rounded-lg border px-3 py-2.5 text-xs transition-colors ${
                    isCurrent
                      ? "border-primary bg-primary/5"
                      : isCompleted
                        ? "border-success/40 bg-success/5"
                        : "border-border/60 bg-muted/10 opacity-70"
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-semibold">
                    {isCurrent ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-primary shrink-0" />
                    ) : isCompleted ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-success shrink-0" />
                    ) : (
                      <Circle className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                    )}
                    <span className="truncate">{step.title}</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-1">
                    {step.subtitle}
                  </p>
                </div>
              );
            })}
          </div>

          {(liveMessage || inProgress || isFailed) && (
            <div
              className={`mt-3 rounded-md px-3 py-2 text-xs font-mono ${
                isFailed
                  ? "bg-danger/10 text-danger"
                  : "bg-muted/40 text-muted-foreground"
              }`}
            >
              {liveMessage ??
                (isFailed
                  ? "Deployment failed before passing health checks. Existing live container (if any) was left untouched."
                  : data.status === "deploying"
                    ? "Container started inside gVisor sandbox; waiting up to 15 minutes for internal port health check before switching Traefik..."
                    : "Worker is processing this deployment...")}
            </div>
          )}
        </div>
      </Card>

      {/* Public Endpoint & Zero-Downtime Cutover Banner */}
      <Card className="p-5 bg-muted/10">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="rounded-lg bg-primary/10 p-2.5 text-primary mt-0.5">
              {hasOtherLiveDeployment ? (
                <ShieldCheck className="h-5 w-5" />
              ) : (
                <Globe className="h-5 w-5" />
              )}
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                {isLive
                  ? "Live Public Endpoint"
                  : hasOtherLiveDeployment
                    ? "Zero-Downtime Traffic Protection"
                    : "Public Endpoint"}
              </p>

              {isLive && data.live_url ? (
                <a
                  href={data.live_url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-sm font-mono font-semibold text-primary hover:underline inline-flex items-center gap-1 mt-0.5"
                >
                  {data.live_url}
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </a>
              ) : hasOtherLiveDeployment && data.project_live_url ? (
                <div className="space-y-1 mt-0.5">
                  <p className="text-sm text-foreground">
                    Live traffic is still being served by deployment{" "}
                    <Link
                      href={`/dashboard/projects/deployments/${data.active_deployment_id}`}
                      className="font-mono font-semibold text-primary hover:underline"
                    >
                      {data.active_deployment_id?.slice(0, 8)}
                    </Link>{" "}
                    at{" "}
                    <a
                      href={data.project_live_url}
                      target="_blank"
                      rel="noreferrer"
                      className="font-mono font-semibold text-primary hover:underline inline-flex items-center gap-1"
                    >
                      {data.project_live_url}
                      <ArrowUpRight className="h-3 w-3" />
                    </a>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {inProgress
                      ? "Traefik will atomically switch traffic to this container only after it boots and passes health checks."
                      : isFailed
                        ? "Because this deployment failed, traffic was never switched — zero downtime occurred."
                        : "This deployment is stopped and no longer receiving traffic."}
                  </p>
                </div>
              ) : inProgress ? (
                <p className="text-sm text-muted-foreground mt-0.5">
                  Endpoint will go live automatically after container health
                  checks pass...
                </p>
              ) : (
                <p className="text-sm text-muted-foreground mt-0.5">
                  This deployment is not currently serving live traffic.
                </p>
              )}
            </div>
          </div>

          <div className="text-xs font-mono text-muted-foreground shrink-0">
            Deployment ID: <span className="text-foreground">{data.id}</span>
          </div>
        </div>
      </Card>

      {/* Container & Network Specs Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="p-5 space-y-2">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground uppercase tracking-wider">
            <Container className="h-4 w-4 text-primary" />
            Container Name
          </div>
          <p className="font-mono text-sm font-semibold break-all">
            {data.container_name ??
              (inProgress ? "Assigning after image build..." : "Not created")}
          </p>
        </Card>

        <Card className="p-5 space-y-2">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground uppercase tracking-wider">
            <Layers className="h-4 w-4 text-primary" />
            Image & Container ID
          </div>
          <p className="font-mono text-sm font-semibold break-all">
            {data.image_tag ??
              (inProgress ? "Building image..." : "No image recorded")}
          </p>
          {data.container_id && (
            <p className="font-mono text-xs text-muted-foreground">
              ID: {data.container_id.slice(0, 12)}
            </p>
          )}
        </Card>

        <Card className="p-5 space-y-2">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground uppercase tracking-wider">
            <Server className="h-4 w-4 text-primary" />
            Edge Routing & Port
          </div>
          <div className="flex items-center gap-2 font-mono text-sm font-semibold">
            <Box className="h-4 w-4 text-muted-foreground" />
            <span>
              Traefik :80 → Container :{data.internal_port ?? data.port ?? 3000}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            Runtime: gVisor (runsc) isolated bridge
          </p>
        </Card>
      </div>
    </div>
  );
};

export default DeploymentsDetails;
