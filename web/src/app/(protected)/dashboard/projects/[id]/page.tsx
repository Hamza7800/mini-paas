"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Copy,
  GitBranch,
  Globe,
  History,
  KeyRound,
  Layers,
  Loader2,
  Play,
  Rocket,
  RotateCcw,
  RotateCw,
  Server,
  ShieldCheck,
  Square,
  Trash2,
  XCircle,
} from "lucide-react";
import {
  Alert,
  AlertDialog,
  Button,
  Card,
  Chip,
  toast,
} from "@heroui/react";
import { useDeploymentEvents } from "@/hooks/use-deployment-events";
import {
  useDeleteDeployment,
  useDeleteProject,
  useNewDeployment,
  useProjectDeployments,
  useProjectDetail,
  useRestartDeployment,
  useRollbackDeployment,
  useStartDeployment,
  useStopDeployment,
} from "@/hooks/use-project";
import {
  DeploymentItem,
  formatStackLabel,
  isDeploymentInProgress,
} from "@/lib/types";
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
  deploying: { label: "Booting", color: "accent", inProgress: true },
  failed: { label: "Failed", color: "danger" },
  crashed: { label: "Crashed", color: "danger" },
  canceled: { label: "Canceled", color: "default" },
  exited: { label: "Stopped", color: "default" },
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
  const stopDep = useStopDeployment();
  const startDep = useStartDeployment();
  const restartDep = useRestartDeployment();
  const rollbackDep = useRollbackDeployment();
  const deleteDep = useDeleteDeployment();
  const deleteProj = useDeleteProject();

  const [confirmDeleteProject, setConfirmDeleteProject] = useState(false);
  const [deploymentToDelete, setDeploymentToDelete] = useState<{
    item: DeploymentItem;
    number: number;
  } | null>(null);

  const deploymentsList = Array.isArray(deploymentsData) ? deploymentsData : [];
  const inProgressDeployment = deploymentsList.find((d) =>
    isDeploymentInProgress(d.status)
  );
  const activeDeployment =
    deploymentsList.find((d) => d.isActive) ??
    (project?.activeDeploymentId
      ? deploymentsList.find((d) => d.id === project.activeDeploymentId)
      : undefined);

  const latestResumableDeployment =
    !activeDeployment && !inProgressDeployment
      ? deploymentsList.find(
          (d) =>
            d.hasContainer &&
            (d.status === "stopped" || d.status === "exited")
        )
      : undefined;

  useDeploymentEvents(
    inProgressDeployment?.id,
    Boolean(inProgressDeployment)
  );

  const isActionBusy =
    newDep.isPending ||
    stopDep.isPending ||
    startDep.isPending ||
    restartDep.isPending ||
    rollbackDep.isPending ||
    deleteDep.isPending ||
    deleteProj.isPending;

  if (isProjectLoading || isDeploymentsLoading) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 text-muted-foreground">
        <Loader2 className="h-7 w-7 animate-spin text-primary" />
        <p className="text-sm">Loading project...</p>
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
              : "Project details could not be retrieved."}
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

  const handleRedeploy = () => {
    newDep.mutate(
      { projectId: id },
      {
        onSuccess: (created) => {
          router.push(`/dashboard/projects/deployments/${created.id}`);
        },
      }
    );
  };

  return (
    <div className="w-full max-w-4xl mx-auto px-4 py-8 space-y-6">
      <Link
        href="/dashboard/projects"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
      >
        <ArrowLeft className="h-4 w-4" />
        Projects
      </Link>

      {/* Project Sub-Navigation */}
      <div className="flex items-center justify-between border-b pb-3 gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <Link href={`/dashboard/projects/${id}`}>
            <Button size="sm" variant="primary">
              <Layers className="mr-1.5 h-3.5 w-3.5" />
              Deployments
              <Chip size="sm" variant="soft" className="ml-1.5">
                {deploymentsList.length}
              </Chip>
            </Button>
          </Link>
          <Link href={`/dashboard/projects/${id}/environment`}>
            <Button size="sm" variant="secondary">
              <KeyRound className="mr-1.5 h-3.5 w-3.5" />
              Environment
              {project?.envCount ? (
                <Chip size="sm" variant="soft" className="ml-1.5">
                  {project.envCount}
                </Chip>
              ) : null}
            </Button>
          </Link>
        </div>

        <Button
          size="sm"
          variant="outline"
          isDisabled={isActionBusy || Boolean(inProgressDeployment)}
          onClick={() => setConfirmDeleteProject(true)}
        >
          <Trash2 className="mr-1.5 h-3.5 w-3.5 text-danger" />
          Delete Project
        </Button>
      </div>

      {/* Unapplied Env Changes Banner */}
      {project?.needsRedeploy && !inProgressDeployment && (
        <Alert status="warning" className="items-center">
          <Alert.Indicator />
          <Alert.Content className="flex-1">
            <Alert.Title className="font-semibold text-sm">
              Environment changes pending redeployment
            </Alert.Title>
            <Alert.Description className="text-xs">
              Your encrypted environment variables changed since the last build.
              Redeploy to apply them with zero downtime.
            </Alert.Description>
          </Alert.Content>
          <Button
            size="sm"
            isDisabled={isActionBusy}
            onClick={handleRedeploy}
          >
            <Rocket className="mr-1.5 h-3.5 w-3.5" />
            Redeploy Now
          </Button>
        </Alert>
      )}

      {/* Project Overview & Controls */}
      <Card className="p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-2xl font-bold tracking-tight">
                {project?.name ?? "Project"}
              </h1>
              {project?.stack && (
                <Chip size="sm" variant="secondary">
                  {formatStackLabel(project.stack)}
                </Chip>
              )}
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
                    {statusMap[inProgressDeployment.status ?? "queued"]
                      ?.label ?? "Deploying"}
                  </span>
                </Chip>
              ) : (
                <Chip size="sm" variant="soft" color="default">
                  Offline
                </Chip>
              )}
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
                  Port {project.internalPort}
                </span>
              </div>
            )}
          </div>

          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {liveUrl && (
              <a href={liveUrl} target="_blank" rel="noreferrer">
                <Button size="sm">
                  <Globe className="mr-1.5 h-3.5 w-3.5" />
                  Visit App
                  <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
                </Button>
              </a>
            )}

            {activeDeployment && !inProgressDeployment && (
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  isDisabled={isActionBusy}
                  onClick={() => {
                    restartDep.mutate(activeDeployment.id, {
                      onSuccess: () => router.refresh(),
                    });
                  }}
                >
                  {restartDep.isPending ? (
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
                    stopDep.mutate(activeDeployment.id, {
                      onSuccess: () => router.refresh(),
                    });
                  }}
                >
                  {stopDep.isPending ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Square className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  Stop
                </Button>
              </>
            )}

            {latestResumableDeployment && (
              <Button
                size="sm"
                variant="secondary"
                isDisabled={isActionBusy}
                onClick={() => {
                  startDep.mutate(latestResumableDeployment.id, {
                    onSuccess: () => router.refresh(),
                  });
                }}
              >
                {startDep.isPending ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="mr-1.5 h-3.5 w-3.5" />
                )}
                Start
              </Button>
            )}

            <Button
              size="sm"
              variant={liveUrl ? "secondary" : "primary"}
              isDisabled={isActionBusy || Boolean(inProgressDeployment)}
              onClick={handleRedeploy}
            >
              {newDep.isPending ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Rocket className="mr-1.5 h-3.5 w-3.5" />
              )}
              {inProgressDeployment ? "Deploying..." : "Redeploy"}
            </Button>
          </div>
        </div>

        {/* Clean Single-Row Status Strip */}
        <div className="rounded-lg border bg-muted/20 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          {activeDeployment && liveUrl ? (
            inProgressDeployment ? (
              <>
                <span className="flex items-center gap-2 text-foreground">
                  <ShieldCheck className="h-4 w-4 text-primary shrink-0" />
                  Live app stays online while the target deployment finishes
                  booting.
                </span>
                <Link
                  href={`/dashboard/projects/deployments/${inProgressDeployment.id}`}
                  className="font-medium text-primary hover:underline shrink-0"
                >
                  View active rollout →
                </Link>
              </>
            ) : (
              <>
                <span className="flex items-center gap-2 text-foreground">
                  <span className="h-2 w-2 rounded-full bg-success shrink-0" />
                  Online and serving traffic
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(liveUrl);
                    toast("Live URL copied", { variant: "success" });
                  }}
                  className="inline-flex items-center gap-1.5 font-medium text-muted-foreground hover:text-foreground transition-colors self-start sm:self-auto"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy Live URL
                </button>
              </>
            )
          ) : inProgressDeployment ? (
            <>
              <span className="flex items-center gap-2 text-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-primary shrink-0" />
                Deployment in progress — endpoint activates automatically once
                healthy.
              </span>
              <Link
                href={`/dashboard/projects/deployments/${inProgressDeployment.id}`}
                className="font-medium text-primary hover:underline shrink-0"
              >
                Watch live logs →
              </Link>
            </>
          ) : (
            <span className="text-muted-foreground">
              Application is offline. Start a previous deployment or click
              Redeploy to build a fresh version.
            </span>
          )}
        </div>
      </Card>

      {/* Deployments List */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold tracking-tight">
            Deployment History
          </h2>
        </div>

        {deploymentsList.length === 0 ? (
          <Card className="p-10 flex flex-col items-center justify-center text-center border-dashed">
            <div className="rounded-full bg-primary/10 p-3 mb-3 text-primary">
              <History className="h-5 w-5" />
            </div>
            <h3 className="text-base font-semibold">No deployments yet</h3>
            <p className="text-sm text-muted-foreground max-w-sm mt-1">
              Click Redeploy above to build and launch this project.
            </p>
          </Card>
        ) : (
          <div className="space-y-2.5">
            {deploymentsList.map((dep, index) => {
              const deployNumber = deploymentsList.length - index;
              const statusKey = dep.status ?? "queued";
              const isLiveDep = dep.isActive;
              const isDepInProgress = isDeploymentInProgress(dep.status);
              const currentStatus = isLiveDep
                ? { label: "Live", color: "success" as const }
                : (statusMap[statusKey] ?? {
                    label: statusKey,
                    color: "default" as const,
                  });

              const canRollbackOrStart =
                !isLiveDep &&
                !inProgressDeployment &&
                dep.hasContainer &&
                (dep.status === "stopped" || dep.status === "exited");

              const isRollbackAction =
                canRollbackOrStart && Boolean(activeDeployment);

              return (
                <Card
                  key={dep.id}
                  className={`px-5 py-4 transition-all hover:border-primary/40 ${
                    isLiveDep ? "border-success/40" : ""
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <Link
                      href={`/dashboard/projects/deployments/${dep.id}`}
                      className="flex items-center gap-2.5 min-w-0 flex-1 group flex-wrap"
                    >
                      <span className="font-semibold text-sm group-hover:text-primary transition-colors">
                        Deployment #{deployNumber}
                      </span>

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
                    </Link>

                    <div className="flex items-center justify-between sm:justify-end gap-2.5 text-xs text-muted-foreground shrink-0">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" />
                        {formatTimestamp(dep.createdAt)}
                      </span>

                      {canRollbackOrStart && (
                        <Button
                          size="sm"
                          variant="secondary"
                          isDisabled={isActionBusy}
                          onClick={() => {
                            if (isRollbackAction) {
                              rollbackDep.mutate(dep.id, {
                                onSuccess: () => router.refresh(),
                              });
                            } else {
                              startDep.mutate(dep.id, {
                                onSuccess: () => router.refresh(),
                              });
                            }
                          }}
                        >
                          {isRollbackAction ? (
                            <>
                              <RotateCcw className="mr-1 h-3 w-3" />
                              Rollback
                            </>
                          ) : (
                            <>
                              <Play className="mr-1 h-3 w-3" />
                              Start
                            </>
                          )}
                        </Button>
                      )}

                      {!isDepInProgress && !isLiveDep && (
                        <Button
                          size="sm"
                          variant="outline"
                          isDisabled={isActionBusy}
                          onClick={() =>
                            setDeploymentToDelete({
                              item: dep,
                              number: deployNumber,
                            })
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5 text-danger" />
                        </Button>
                      )}

                      <Link
                        href={`/dashboard/projects/deployments/${dep.id}`}
                        className="inline-flex items-center gap-1 font-medium text-foreground hover:text-primary transition-colors pl-1"
                      >
                        Logs & Details
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Delete Project Confirmation AlertDialog */}
      <AlertDialog
        isOpen={confirmDeleteProject}
        onOpenChange={setConfirmDeleteProject}
      >
        <AlertDialog.Backdrop isDismissable>
          <AlertDialog.Container>
            <AlertDialog.Dialog className="sm:max-w-md">
              <AlertDialog.CloseTrigger />
              <AlertDialog.Header>
                <AlertDialog.Icon status="danger" />
                <AlertDialog.Heading>
                  Delete {project?.name}?
                </AlertDialog.Heading>
              </AlertDialog.Header>
              <AlertDialog.Body>
                <p className="text-sm text-muted-foreground">
                  This permanently deletes the project, removes its live route,
                  destroys all deployment containers, images, and isolated
                  networks, and erases all encrypted environment variables.
                </p>
              </AlertDialog.Body>
              <AlertDialog.Footer className="gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setConfirmDeleteProject(false)}
                >
                  Cancel
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  isDisabled={deleteProj.isPending}
                  onClick={() => {
                    deleteProj.mutate(id, {
                      onSuccess: () => {
                        setConfirmDeleteProject(false);
                        router.push("/dashboard/projects");
                        router.refresh();
                      },
                    });
                  }}
                >
                  {deleteProj.isPending && (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  )}
                  Delete Project
                </Button>
              </AlertDialog.Footer>
            </AlertDialog.Dialog>
          </AlertDialog.Container>
        </AlertDialog.Backdrop>
      </AlertDialog>

      {/* Delete Single Deployment Confirmation AlertDialog */}
      <AlertDialog
        isOpen={Boolean(deploymentToDelete)}
        onOpenChange={(open) => {
          if (!open) setDeploymentToDelete(null);
        }}
      >
        <AlertDialog.Backdrop isDismissable>
          <AlertDialog.Container>
            <AlertDialog.Dialog className="sm:max-w-md">
              <AlertDialog.CloseTrigger />
              <AlertDialog.Header>
                <AlertDialog.Icon status="danger" />
                <AlertDialog.Heading>
                  Delete Deployment #{deploymentToDelete?.number}?
                </AlertDialog.Heading>
              </AlertDialog.Header>
              <AlertDialog.Body>
                <p className="text-sm text-muted-foreground">
                  This removes the stopped container, its built image, and its
                  isolated bridge network from the host, along with its saved
                  build logs.
                </p>
              </AlertDialog.Body>
              <AlertDialog.Footer className="gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setDeploymentToDelete(null)}
                >
                  Cancel
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  isDisabled={deleteDep.isPending}
                  onClick={() => {
                    if (!deploymentToDelete) return;
                    deleteDep.mutate(deploymentToDelete.item.id, {
                      onSuccess: () => {
                        setDeploymentToDelete(null);
                        router.refresh();
                      },
                    });
                  }}
                >
                  {deleteDep.isPending && (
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
}
