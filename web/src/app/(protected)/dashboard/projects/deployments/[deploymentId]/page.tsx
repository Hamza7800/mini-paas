"use client";

import { useDeploymentEvents } from "@/hooks/use-deployment-events";
import {
  useDeploymentDetails,
  useRedeployDeployment,
  useRestartDeployment,
  useStartDeployment,
  useStopDeployment,
} from "@/hooks/use-project";
import { DeploymentStatus, isDeploymentInProgress } from "@/lib/types";
import { Button, Card, Chip, toast } from "@heroui/react";
import {
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  Circle,
  Clock,
  Copy,
  GitBranch,
  Globe,
  Loader2,
  Play,
  Rocket,
  RotateCw,
  Server,
  ShieldCheck,
  Square,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useRouter } from "nextjs-toploader/app";

const statusMap: Record<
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
  deploying: {
    label: "Booting",
    color: "accent",
    inProgress: true,
  },
  failed: { label: "Failed", color: "danger" },
  crashed: { label: "Crashed", color: "danger" },
  canceled: { label: "Canceled", color: "default" },
  exited: { label: "Stopped", color: "default" },
  stopped: { label: "Stopped", color: "default" },
};

const PIPELINE_STEPS: {
  key: DeploymentStatus;
  title: string;
}[] = [
  { key: "queued", title: "Queued" },
  { key: "cloning", title: "Cloning" },
  { key: "building", title: "Building" },
  { key: "deploying", title: "Health Check" },
  { key: "running", title: "Live" },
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
    case "exited":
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

function formatTimestamp(date: Date | string | null) {
  if (!date) return "—";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(date));
}

const DeploymentsDetails = () => {
  const { deploymentId } = useParams<{ deploymentId: string }>();
  const router = useRouter();
  const { data, isLoading, error } = useDeploymentDetails(deploymentId);

  const stopMutation = useStopDeployment();
  const startMutation = useStartDeployment();
  const restartMutation = useRestartDeployment();
  const redeployMutation = useRedeployDeployment();

  const inProgress = isDeploymentInProgress(data?.status);
  const { liveMessage } = useDeploymentEvents(deploymentId, inProgress);

  const isActionBusy =
    stopMutation.isPending ||
    startMutation.isPending ||
    restartMutation.isPending ||
    redeployMutation.isPending;

  if (isLoading) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 text-muted-foreground">
        <Loader2 className="h-7 w-7 animate-spin text-primary" />
        <p className="text-sm">Loading deployment...</p>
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
  const isStopped = data.status === "stopped" || data.status === "exited";
  const isFailed = data.status === "failed" || data.status === "crashed";
  const canStart = isStopped && data.has_container && !inProgress;

  const currentStatus = isLive
    ? { label: "Live", color: "success" as const }
    : (statusMap[data.status] ?? {
        label: data.status,
        color: "default" as const,
      });

  const stepIndex = getStepIndex(data.status);
  const hasOtherLiveDeployment =
    !isLive &&
    Boolean(data.active_deployment_id) &&
    data.active_deployment_id !== data.id &&
    Boolean(data.project_live_url);

  return (
    <div className="w-full max-w-4xl mx-auto px-4 py-8 space-y-6">
      <div>
        <Link
          href={`/dashboard/projects/${data.project_id}`}
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          {data.project_name || "Project"}
        </Link>
      </div>

      {/* Unified Deployment Card */}
      <Card className="p-6 space-y-6">
        {/* Header & Controls */}
        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-2xl font-bold tracking-tight">
                Deployment #{data.deployment_number}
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

            <p className="text-sm text-muted-foreground">
              {data.project_name}
            </p>
          </div>

          {/* Synced Action Buttons */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isLive && data.live_url && (
              <a href={data.live_url} target="_blank" rel="noreferrer">
                <Button size="sm">
                  <Globe className="mr-1.5 h-3.5 w-3.5" />
                  Visit App
                  <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
                </Button>
              </a>
            )}

            {isLive && !inProgress && (
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  isDisabled={isActionBusy}
                  onClick={() => {
                    restartMutation.mutate(data.id, {
                      onSuccess: () => router.refresh(),
                    });
                  }}
                >
                  {restartMutation.isPending ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RotateCw className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  Restart
                </Button>

                <Button
                  size="sm"
                  variant="outline"
                  isDisabled={isActionBusy}
                  onClick={() => {
                    stopMutation.mutate(data.id, {
                      onSuccess: () => router.refresh(),
                    });
                  }}
                >
                  {stopMutation.isPending ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Square className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  Stop
                </Button>
              </>
            )}

            {canStart && (
              <Button
                size="sm"
                variant="secondary"
                isDisabled={isActionBusy}
                onClick={() => {
                  startMutation.mutate(data.id, {
                    onSuccess: () => router.refresh(),
                  });
                }}
              >
                {startMutation.isPending ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="mr-1.5 h-3.5 w-3.5" />
                )}
                Start
              </Button>
            )}

            {inProgress ? (
              <Button size="sm" variant="secondary" isDisabled>
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                {data.status === "deploying" ? "Booting..." : "Deploying..."}
              </Button>
            ) : (
              <Button
                size="sm"
                variant={isLive ? "secondary" : "primary"}
                isDisabled={isActionBusy}
                onClick={() => {
                  redeployMutation.mutate(data.id, {
                    onSuccess: (res) => {
                      if (res.data?.id) {
                        router.push(
                          `/dashboard/projects/deployments/${res.data.id}`
                        );
                      }
                      router.refresh();
                    },
                  });
                }}
              >
                {redeployMutation.isPending ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Rocket className="mr-1.5 h-3.5 w-3.5" />
                )}
                Redeploy
              </Button>
            )}
          </div>
        </div>

        {/* Zero-Downtime Protection Notice (only shown during rollout or failed rollout when another version is live) */}
        {hasOtherLiveDeployment && data.project_live_url && (inProgress || isFailed) && (
          <div className="rounded-lg border bg-muted/20 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-2 text-foreground">
              <ShieldCheck className="h-4 w-4 text-primary shrink-0" />
              {inProgress
                ? "Zero-downtime rollout: your current live app stays online until this build passes health checks."
                : "Zero-downtime protection: traffic was not switched because this build failed."}
            </span>
            <a
              href={data.project_live_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-medium text-primary hover:underline shrink-0"
            >
              Open Live App
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </div>
        )}

        {/* Compact 5-Step Pipeline */}
        <div className="space-y-3 pt-4 border-t">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {PIPELINE_STEPS.map((step, idx) => {
              const isCompleted =
                !isFailed &&
                (stepIndex > idx ||
                  (idx === 4 &&
                    (data.status === "running" ||
                      data.status === "active" ||
                      isStopped)));
              const isCurrent = !isFailed && stepIndex === idx && !isCompleted;

              return (
                <div
                  key={step.key}
                  className={`rounded-md border px-3 py-2 text-xs flex items-center gap-2 transition-colors ${
                    isCurrent
                      ? "border-primary bg-primary/5 font-semibold text-foreground"
                      : isCompleted
                        ? "border-success/30 bg-success/5 text-foreground"
                        : "border-border/60 bg-muted/10 text-muted-foreground"
                  }`}
                >
                  {isCurrent ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-primary shrink-0" />
                  ) : isCompleted ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-success shrink-0" />
                  ) : (
                    <Circle className="h-3.5 w-3.5 text-muted-foreground/60 shrink-0" />
                  )}
                  <span className="truncate">{step.title}</span>
                </div>
              );
            })}
          </div>

          {(inProgress || isFailed) && (
            <div
              className={`rounded-md px-3.5 py-2.5 text-xs ${
                isFailed
                  ? "bg-danger/10 text-danger"
                  : "bg-muted/40 text-muted-foreground"
              }`}
            >
              {liveMessage ??
                (isFailed
                  ? "Deployment failed. Click Redeploy to build a fresh version."
                  : data.status === "deploying"
                    ? "Starting application and verifying health (up to 15 minutes on slow hosts)..."
                    : "Processing deployment...")}
            </div>
          )}
        </div>

        {/* Clean Metadata Summary Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t text-xs">
          <div className="space-y-1">
            <span className="text-muted-foreground flex items-center gap-1.5">
              <Globe className="h-3.5 w-3.5" />
              Endpoint
            </span>
            {isLive && data.live_url ? (
              <div className="flex items-center gap-2">
                <a
                  href={data.live_url}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-primary hover:underline inline-flex items-center gap-1"
                >
                  Open Live App
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </a>
                <button
                  type="button"
                  title="Copy live URL"
                  onClick={() => {
                    if (data.live_url) {
                      void navigator.clipboard.writeText(data.live_url);
                      toast("Live URL copied", { variant: "success" });
                    }
                  }}
                  className="text-muted-foreground hover:text-foreground transition-colors"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <p className="font-medium text-foreground">
                {inProgress
                  ? "Activating after health check..."
                  : isStopped
                    ? "Stopped (Offline)"
                    : "Not active"}
              </p>
            )}
          </div>

          <div className="space-y-1">
            <span className="text-muted-foreground flex items-center gap-1.5">
              <GitBranch className="h-3.5 w-3.5" />
              Source & Port
            </span>
            <div className="flex items-center gap-2 flex-wrap">
              {data.repo_url && (
                <a
                  href={data.repo_url.replace(/\.git$/, "")}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-foreground hover:text-primary transition-colors inline-flex items-center gap-1 truncate max-w-full"
                >
                  <span className="truncate">
                    {formatRepoSlug(data.repo_url)}
                  </span>
                  <ArrowUpRight className="h-3 w-3 shrink-0" />
                </a>
              )}
              <span className="inline-flex items-center gap-1 font-mono text-muted-foreground">
                <Server className="h-3 w-3" />
                Port {data.internal_port ?? data.port ?? 3000}
              </span>
            </div>
          </div>

          <div className="space-y-1">
            <span className="text-muted-foreground flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5" />
              Created
            </span>
            <p className="font-medium text-foreground">
              {formatTimestamp(data.created_at)}
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
};

export default DeploymentsDetails;
