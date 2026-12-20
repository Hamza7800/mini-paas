"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useDeploymentEvents } from "@/hooks/use-deployment-events";
import {
  useDeleteDeployment,
  useDeploymentDetails,
  useDeploymentLogs,
  useRedeployDeployment,
  useRestartDeployment,
  useRollbackDeployment,
  useStartDeployment,
  useStopDeployment,
} from "@/hooks/use-project";
import {
  DeploymentStatus,
  formatStackLabel,
  isDeploymentInProgress,
} from "@/lib/types";
import {
  AlertDialog,
  Button,
  Card,
  Chip,
  Input,
  Tabs,
  TextField,
  toast,
} from "@heroui/react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  Circle,
  Clock,
  Copy,
  GitBranch,
  Globe,
  KeyRound,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Rocket,
  RotateCcw,
  RotateCw,
  Search,
  Server,
  ShieldCheck,
  Square,
  Terminal,
  Trash2,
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

function getLogLineStyle(line: string): string {
  const lower = line.toLowerCase();
  if (line.includes("✖") || lower.includes("error") || lower.includes("failed")) {
    return "text-red-400";
  }
  if (line.includes("✓")) {
    return "text-emerald-400 font-medium";
  }
  if (line.includes("▶ Stage")) {
    return "text-sky-400 font-semibold";
  }
  if (lower.includes("warn")) {
    return "text-amber-300";
  }
  return "text-zinc-200";
}

const DeploymentsDetails = () => {
  const { deploymentId } = useParams<{ deploymentId: string }>();
  const router = useRouter();
  const { data, isLoading, error } = useDeploymentDetails(deploymentId);

  const stopMutation = useStopDeployment();
  const startMutation = useStartDeployment();
  const restartMutation = useRestartDeployment();
  const redeployMutation = useRedeployDeployment();
  const rollbackMutation = useRollbackDeployment();
  const deleteMutation = useDeleteDeployment();

  const [logTab, setLogTab] = useState<"build" | "runtime">("build");
  const [logFilter, setLogFilter] = useState("");
  const [autoFollow, setAutoFollow] = useState(true);
  const [liveRuntimeTail, setLiveRuntimeTail] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const consoleEndRef = useRef<HTMLDivElement | null>(null);

  const inProgress = isDeploymentInProgress(data?.status);
  const { liveMessage, streamedBuildLines, isConnected } = useDeploymentEvents(
    deploymentId,
    inProgress
  );

  const {
    data: buildLogsData,
    isLoading: isBuildLogsLoading,
    refetch: refetchBuildLogs,
    isRefetching: isBuildLogsRefetching,
  } = useDeploymentLogs(deploymentId, "build", {
    enabled: true,
    livePoll: inProgress && !isConnected,
  });

  const {
    data: runtimeLogsData,
    isLoading: isRuntimeLogsLoading,
    refetch: refetchRuntimeLogs,
    isRefetching: isRuntimeLogsRefetching,
  } = useDeploymentLogs(deploymentId, "runtime", {
    enabled: logTab === "runtime",
    livePoll:
      logTab === "runtime" && liveRuntimeTail && Boolean(data?.has_container),
  });

  const combinedBuildLines = useMemo(() => {
    const baseText = buildLogsData?.logs ?? "";
    const baseLines = baseText ? baseText.split(/\r?\n/) : [];
    if (streamedBuildLines.length === 0) {
      return baseLines;
    }

    // Merge buffered API lines with live SSE lines without duplicating trailing overlap
    const baseSet = new Set(baseLines.slice(-150));
    const extra = streamedBuildLines.filter((line) => !baseSet.has(line));
    return [...baseLines, ...extra];
  }, [buildLogsData?.logs, streamedBuildLines]);

  const runtimeLines = useMemo(() => {
    const raw = runtimeLogsData?.logs ?? "";
    return raw ? raw.split(/\r?\n/).filter((l) => l.length > 0) : [];
  }, [runtimeLogsData?.logs]);

  const activeLines = logTab === "build" ? combinedBuildLines : runtimeLines;
  const filteredLines = useMemo(() => {
    const q = logFilter.trim().toLowerCase();
    if (!q) return activeLines;
    return activeLines.filter((line) => line.toLowerCase().includes(q));
  }, [activeLines, logFilter]);

  useEffect(() => {
    if (autoFollow && consoleEndRef.current) {
      consoleEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [filteredLines.length, autoFollow, logTab]);

  const isActionBusy =
    stopMutation.isPending ||
    startMutation.isPending ||
    restartMutation.isPending ||
    redeployMutation.isPending ||
    rollbackMutation.isPending ||
    deleteMutation.isPending;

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
  const hasOtherLiveDeployment =
    !isLive &&
    Boolean(data.active_deployment_id) &&
    data.active_deployment_id !== data.id &&
    Boolean(data.project_live_url);

  const canResumeContainer = isStopped && data.has_container && !inProgress;
  const isRollback = canResumeContainer && hasOtherLiveDeployment;

  const currentStatus = isLive
    ? { label: "Live", color: "success" as const }
    : (statusMap[data.status] ?? {
        label: data.status,
        color: "default" as const,
      });

  const stepIndex = getStepIndex(data.status);

  return (
    <div className="w-full max-w-5xl mx-auto px-4 py-8 space-y-6">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <Link
          href={`/dashboard/projects/${data.project_id}`}
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          {data.project_name || "Project"}
        </Link>

        <Link
          href={`/dashboard/projects/${data.project_id}/environment`}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          <KeyRound className="h-3.5 w-3.5" />
          Environment Variables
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
              {data.stack && (
                <Chip size="sm" variant="secondary">
                  {formatStackLabel(data.stack)}
                </Chip>
              )}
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

            <p className="text-sm text-muted-foreground">{data.project_name}</p>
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

            {canResumeContainer && (
              <Button
                size="sm"
                variant="secondary"
                isDisabled={isActionBusy}
                onClick={() => {
                  if (isRollback) {
                    rollbackMutation.mutate(data.id, {
                      onSuccess: () => router.refresh(),
                    });
                  } else {
                    startMutation.mutate(data.id, {
                      onSuccess: () => router.refresh(),
                    });
                  }
                }}
              >
                {rollbackMutation.isPending || startMutation.isPending ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : isRollback ? (
                  <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                ) : (
                  <Play className="mr-1.5 h-3.5 w-3.5" />
                )}
                {isRollback ? "Rollback to This" : "Start"}
              </Button>
            )}

            {inProgress ? (
              <Button size="sm" variant="secondary" isDisabled>
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                {data.status === "deploying" ? "Booting..." : "Deploying..."}
              </Button>
            ) : (
              <>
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

                <Button
                  size="sm"
                  variant="outline"
                  isDisabled={isActionBusy}
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 className="h-3.5 w-3.5 text-danger" />
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Zero-Downtime Protection Notice */}
        {hasOtherLiveDeployment &&
          data.project_live_url &&
          (inProgress || isFailed) && (
            <div className="rounded-lg border bg-muted/20 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <span className="flex items-center gap-2 text-foreground">
                <ShieldCheck className="h-4 w-4 text-primary shrink-0" />
                {inProgress
                  ? "Zero-downtime rollout: your current live app stays online until this container passes health checks."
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
                  ? "Deployment failed. Inspect the Build Logs below or click Redeploy."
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

      {/* Vercel-Style Logs Console Card with HeroUI Tabs */}
      <Card className="p-0 overflow-hidden">
        <Tabs
          selectedKey={logTab}
          onSelectionChange={(key) => {
            setLogTab(key === "runtime" ? "runtime" : "build");
          }}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3.5 border-b bg-muted/20">
            <div className="flex items-center gap-3">
              <Terminal className="h-4 w-4 text-primary shrink-0" />
              <Tabs.ListContainer>
                <Tabs.List aria-label="Deployment logs">
                  <Tabs.Tab id="build">
                    Build Logs
                    {inProgress && (
                      <span className="ml-1.5 h-1.5 w-1.5 rounded-full bg-primary animate-ping inline-block" />
                    )}
                    <Tabs.Indicator />
                  </Tabs.Tab>
                  <Tabs.Tab id="runtime">
                    Runtime Logs
                    {isLive && (
                      <span className="ml-1.5 h-1.5 w-1.5 rounded-full bg-success inline-block" />
                    )}
                    <Tabs.Indicator />
                  </Tabs.Tab>
                </Tabs.List>
              </Tabs.ListContainer>
            </div>

            {/* Console Toolbar */}
            <div className="flex items-center gap-2 flex-wrap">
              <div className="relative w-44 sm:w-52">
                <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
                <TextField
                  aria-label="Filter log lines"
                  value={logFilter}
                  onChange={setLogFilter}
                >
                  <Input
                    variant="secondary"
                    placeholder="Filter logs..."
                    className="pl-8 h-8 text-xs"
                  />
                </TextField>
              </div>

              {logTab === "runtime" && data.has_container && (
                <Button
                  size="sm"
                  variant={liveRuntimeTail ? "primary" : "secondary"}
                  onClick={() => setLiveRuntimeTail((v) => !v)}
                >
                  {liveRuntimeTail ? (
                    <>
                      <Pause className="mr-1 h-3 w-3" />
                      Live
                    </>
                  ) : (
                    <>
                      <Play className="mr-1 h-3 w-3" />
                      Paused
                    </>
                  )}
                </Button>
              )}

              <Button
                size="sm"
                variant={autoFollow ? "primary" : "secondary"}
                onClick={() => setAutoFollow((v) => !v)}
              >
                <ArrowDown className="mr-1 h-3 w-3" />
                Follow
              </Button>

              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  if (logTab === "build") {
                    void refetchBuildLogs();
                  } else {
                    void refetchRuntimeLogs();
                  }
                }}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${
                    isBuildLogsRefetching || isRuntimeLogsRefetching
                      ? "animate-spin"
                      : ""
                  }`}
                />
              </Button>

              <Button
                size="sm"
                variant="secondary"
                isDisabled={filteredLines.length === 0}
                onClick={() => {
                  void navigator.clipboard.writeText(filteredLines.join("\n"));
                  toast("Logs copied to clipboard", { variant: "success" });
                }}
              >
                <Copy className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          <Tabs.Panel id="build" className="p-0">
            <div className="bg-zinc-950 text-zinc-200 font-mono text-xs h-[420px] overflow-y-auto p-4 space-y-1 selection:bg-primary/30">
              {isBuildLogsLoading && filteredLines.length === 0 ? (
                <div className="h-full flex items-center justify-center gap-2 text-zinc-400">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading build output...
                </div>
              ) : filteredLines.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-zinc-500 gap-1.5">
                  {inProgress ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin text-zinc-400" />
                      <span>Waiting for worker log stream...</span>
                    </>
                  ) : logFilter ? (
                    <span>No build log lines match &ldquo;{logFilter}&rdquo;.</span>
                  ) : (
                    <span>
                      No build logs recorded for this deployment.
                    </span>
                  )}
                </div>
              ) : (
                filteredLines.map((line, idx) => (
                  <div
                    key={`${idx}-${line.slice(0, 24)}`}
                    className="flex gap-3 leading-relaxed hover:bg-zinc-900/70 px-1.5 rounded"
                  >
                    <span className="text-zinc-600 select-none w-8 text-right shrink-0">
                      {idx + 1}
                    </span>
                    <span
                      className={`whitespace-pre-wrap break-all ${getLogLineStyle(
                        line
                      )}`}
                    >
                      {line}
                    </span>
                  </div>
                ))
              )}
              <div ref={consoleEndRef} />
            </div>
          </Tabs.Panel>

          <Tabs.Panel id="runtime" className="p-0">
            <div className="bg-zinc-950 text-zinc-200 font-mono text-xs h-[420px] overflow-y-auto p-4 space-y-1 selection:bg-primary/30">
              {isRuntimeLogsLoading && filteredLines.length === 0 ? (
                <div className="h-full flex items-center justify-center gap-2 text-zinc-400">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Fetching container stdout/stderr...
                </div>
              ) : !data.has_container ? (
                <div className="h-full flex items-center justify-center text-zinc-500">
                  {inProgress
                    ? "Runtime logs will appear once the container finishes building and starts."
                    : "No container exists on disk for this deployment."}
                </div>
              ) : filteredLines.length === 0 ? (
                <div className="h-full flex items-center justify-center text-zinc-500">
                  {logFilter
                    ? `No runtime log lines match "${logFilter}".`
                    : "Container has not written any stdout/stderr output yet."}
                </div>
              ) : (
                filteredLines.map((line, idx) => (
                  <div
                    key={`${idx}-${line.slice(0, 24)}`}
                    className="flex gap-3 leading-relaxed hover:bg-zinc-900/70 px-1.5 rounded"
                  >
                    <span className="text-zinc-600 select-none w-8 text-right shrink-0">
                      {idx + 1}
                    </span>
                    <span
                      className={`whitespace-pre-wrap break-all ${getLogLineStyle(
                        line
                      )}`}
                    >
                      {line}
                    </span>
                  </div>
                ))
              )}
              <div ref={consoleEndRef} />
            </div>
          </Tabs.Panel>
        </Tabs>
      </Card>

      {/* Delete Deployment AlertDialog */}
      <AlertDialog isOpen={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialog.Backdrop isDismissable>
          <AlertDialog.Container>
            <AlertDialog.Dialog className="sm:max-w-md">
              <AlertDialog.CloseTrigger />
              <AlertDialog.Header>
                <AlertDialog.Icon status="danger" />
                <AlertDialog.Heading>
                  Delete Deployment #{data.deployment_number}?
                </AlertDialog.Heading>
              </AlertDialog.Header>
              <AlertDialog.Body>
                <p className="text-sm text-muted-foreground">
                  {isLive
                    ? "This deployment is currently LIVE. Deleting it will immediately take your application offline, remove its route, and destroy its container, image, and isolated bridge network."
                    : "This permanently destroys this deployment's stopped container, built image, isolated bridge network, and saved build logs."}
                </p>
              </AlertDialog.Body>
              <AlertDialog.Footer className="gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setConfirmDelete(false)}
                >
                  Cancel
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  isDisabled={deleteMutation.isPending}
                  onClick={() => {
                    const projectId = data.project_id;
                    deleteMutation.mutate(data.id, {
                      onSuccess: () => {
                        setConfirmDelete(false);
                        router.push(`/dashboard/projects/${projectId}`);
                        router.refresh();
                      },
                    });
                  }}
                >
                  {deleteMutation.isPending && (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  )}
                  Delete Deployment
                </Button>
              </AlertDialog.Footer>
            </AlertDialog.Dialog>
          </AlertDialog.Container>
        </AlertDialog.Backdrop>
      </AlertDialog>
    </div>
  );
};

export default DeploymentsDetails;
