"use client";

import Link from "next/link";
import {useParams} from "next/navigation";
import {
    ArrowLeft,
    ArrowUpRight,
    CheckCircle2,
    Clock,
    Container,
    History,
    Loader2,
    Rocket,
    Server,
    XCircle,
} from "lucide-react";
import {Button, Card, Chip, Spinner} from "@heroui/react";
import {useNewDeployment, useProjectDeployments} from "@/hooks/use-project";
import type {DeploymentStatus} from "@/server/db/schema";
import {useRouter} from "nextjs-toploader/app";

// type DeploymentItem = {
//   id: string;
//   projectId: string | null;
//   status: DeploymentStatus | null;
//   containerName: string | null;
//   host_port: number | null;
//   createdAt: Date | string;
//   updatedAt: Date | string | null;
// };

const statusMap: Record<
    string,
    {
        label: string;
        color: "success" | "warning" | "danger" | "accent" | "default";
        inProgress?: boolean;
    }
> = {
    running: {label: "Running", color: "success"},
    active: {label: "Live", color: "success"},
    queued: {label: "Queued", color: "warning", inProgress: true},
    cloning: {label: "Cloning", color: "accent", inProgress: true},
    building: {label: "Building", color: "accent", inProgress: true},
    deploying: {label: "Deploying", color: "accent", inProgress: true},
    failed: {label: "Failed", color: "danger"},
    crashed: {label: "Crashed", color: "danger"},
    canceled: {label: "Canceled", color: "default"},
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

export default function ProjectDetails() {
    const {id} = useParams<{ id: string }>();
    const router = useRouter()
    const {data, isLoading, error} = useProjectDeployments(id);
    const newDep = useNewDeployment()
    // Supports both `res` ({ success, data: [...] }) or unwrapped array `[...]`
    const deploymentsList = Array.isArray(data) ? data : [];

    if (isLoading) {
        return (
            <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 text-muted-foreground">
                <Loader2 className="h-7 w-7 animate-spin text-primary"/>
                <p className="text-sm">Loading project deployments...</p>
            </div>
        );
    }

    if (error || !data) {
        return (
            <div className="max-w-3xl mx-auto px-4 py-12">
                <Card className="p-8 text-center space-y-4">
                    <div className="mx-auto rounded-full bg-danger/10 p-3 w-fit text-danger">
                        <XCircle className="h-6 w-6"/>
                    </div>
                    <h2 className="text-lg font-semibold">Unable to load deployments</h2>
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

    return (
        <div className="w-full max-w-5xl mx-auto px-4 py-8 space-y-6">
            {/* Top Breadcrumb */}
            <Link
                href="/dashboard/projects"
                className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
            >
                <ArrowLeft className="h-4 w-4"/>
                Back to Projects
            </Link>

            {/* Page Header */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                    <div className="flex items-center gap-2.5">
                        <h1 className="text-2xl font-bold tracking-tight">Deployments</h1>
                        <Chip size="sm" variant="soft">
                            {deploymentsList.length}
                        </Chip>
                    </div>
                    <p className="text-xs font-mono text-muted-foreground mt-1">
                        Project ID: {id}
                    </p>
                </div>

                {/*<Link href="/dashboard/projects/new">*/}
                <Button isPending={newDep.isPending} size="sm" onClick={() => {
                    newDep.mutate({
                        projectId: id,
                        //TODO NEED TO CHANGE THIS
                        repoUrl: "https://github.com/Hamza7800/mini-paas-pnpm-test.git"
                    }, {
                        onSuccess: (data) => {
                            router.push(`/dashboard/projects/deployments/${data.id}`)
                        }
                    })
                }}>
                    {newDep.isPending ? <Spinner color={"warning"} size={"sm"}/> : <Rocket className="mr-2 h-4 w-4"/>}
                    {/*<Rocket className="mr-2 h-4 w-4"/>*/}
                    New Deployment
                </Button>
                {/*</Link>*/}
            </div>

            {/* Empty State */}
            {deploymentsList.length === 0 ? (
                <Card className="p-12 flex flex-col items-center justify-center text-center border-dashed">
                    <div className="rounded-full bg-primary/10 p-3 mb-4 text-primary">
                        <History className="h-6 w-6"/>
                    </div>
                    <h2 className="text-lg font-semibold">No deployments yet</h2>
                    <p className="text-sm text-muted-foreground max-w-sm mt-1">
                        This project has not been deployed yet. Trigger a build to launch
                        your container.
                    </p>
                </Card>
            ) : (
                /* Deployments List */
                <div className="space-y-3">
                    {deploymentsList.map((dep, index) => {
                        const statusKey = dep.status ?? "queued";
                        const currentStatus = statusMap[statusKey] ?? {
                            label: statusKey,
                            color: "default" as const,
                        };

                        return (
                            <Link
                                key={dep.id}
                                href={`/dashboard/projects/deployments/${dep.id}`}
                                className="block group"
                            >
                                <Card className="p-5 hover:border-primary/50 transition-all">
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
                                <Loader2 className="h-3 w-3 animate-spin"/>
                            ) : statusKey === "running" ||
                            statusKey === "active" ? (
                                <CheckCircle2 className="h-3 w-3"/>
                            ) : null}
                              {currentStatus.label}
                          </span>
                                                </Chip>

                                                {index === 0 && (
                                                    <Chip size="sm" variant="secondary">
                                                        Latest
                                                    </Chip>
                                                )}

                                                <span
                                                    className="font-mono text-sm font-semibold group-hover:text-primary transition-colors truncate">
                          {dep.id.slice(0, 8)}...{dep.id.slice(-4)}
                        </span>
                                            </div>

                                            <div
                                                className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1.5">
                          <Container className="h-3.5 w-3.5"/>
                            {dep.containerName ?? "Container pending..."}
                        </span>

                                                <span className="inline-flex items-center gap-1.5 font-mono">
                          <Server className="h-3.5 w-3.5"/>
                          Port: {dep.hostPort ?? "Unassigned"}
                        </span>
                                            </div>
                                        </div>

                                        {/* Right: Timestamp & Inspect Link */}
                                        <div
                                            className="flex items-center justify-between md:justify-end gap-4 pt-3 md:pt-0 border-t md:border-t-0 text-xs text-muted-foreground shrink-0">
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5"/>
                          {formatTimestamp(dep.createdAt)}
                      </span>

                                            <span
                                                className="inline-flex items-center gap-1 font-medium text-foreground group-hover:text-primary transition-colors">
                        Inspect
                        <ArrowUpRight className="h-4 w-4"/>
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
    );
}
