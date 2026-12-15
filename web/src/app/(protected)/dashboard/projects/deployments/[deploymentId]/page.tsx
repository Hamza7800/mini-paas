"use client";
import {
    useDeploymentDetails,
    // useStopContainer,
    // useUpdateStatus,
} from "@/hooks/use-project";
import {Button, Card, Chip} from "@heroui/react";
import {
    ArrowLeft,
    ArrowUpRight,
    Box,
    CheckCircle2,
    Container,
    GitBranch,
    Globe,
    Layers,
    Loader2,
    Server,
    XCircle,
} from "lucide-react";
import Link from "next/link";
import {useParams} from "next/navigation";
import {useDeploymentEvents} from "@/hooks/use-deployment-events";
import {useRouter} from "nextjs-toploader/app";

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
    cloning: {label: "Cloning Repo", color: "accent", inProgress: true},
    building: {label: "Building Image", color: "accent", inProgress: true},
    deploying: {label: "Starting Container", color: "accent", inProgress: true},
    failed: {label: "Failed", color: "danger"},
    crashed: {label: "Crashed", color: "danger"},
    canceled: {label: "Canceled", color: "default"},
    exited: {label: "Exited", color: "default"},
};

const DeploymentsDetails = () => {
    const {deploymentId} = useParams<{ deploymentId: string }>();
    const {data, isLoading, error} = useDeploymentDetails(deploymentId);
    // const { mutate: stopContainerAction } = useStopContainer();
    const router = useRouter();

    useDeploymentEvents(deploymentId);
    // TODO: NEED TO FIX THIS REDIS POSTGRES SYNC ISSUE

    if (isLoading) {
        return (
            <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 text-muted-foreground">
                <Loader2 className="h-7 w-7 animate-spin text-primary"/>
                <p className="text-sm">Fetching live container details...</p>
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
                    <h2 className="text-lg font-semibold">Unable to load deployment</h2>
                    <p className="text-sm text-muted-foreground">
                        {error instanceof Error
                            ? error.message
                            : "Deployment details could not be retrieved."}
                    </p>
                    <Link href="/dashboard/projects">Back to Projects</Link>
                </Card>
            </div>
        );
    }

    const currentStatus = statusMap[data.status] ?? {
        label: data.status,
        color: "default" as const,
    };

    //   const repoSlug = data?.repo_url
    //     .replace(/^https?:\/\/(www\.)?github\.com\//, "")
    //     .replace(/\.git$/, "");

    const appName =
        data.container?.containerName?.replace(/^minipaas-app-/, "") ||
        // repoSlug.split("/")[1] ||
        "Deployment";

    return (
        <div className="w-full max-w-5xl mx-auto px-4 py-8 space-y-6">

            <div>
                <Button
                    onClick={() => {
                        router.back()
                    }}
                    variant={"outline"}
                    // href="/dashboard/projects"
                    className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
                >
                    <ArrowLeft className="h-4 w-4"/>
                    Back
                </Button>
                {/*<Link*/}
                {/*    href="/dashboard/projects"*/}
                {/*    className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"*/}
                {/*>*/}
                {/*    <ArrowLeft className="h-4 w-4"/>*/}
                {/*    Back to Projects*/}
                {/*</Link>*/}
            </div>
            {/* Header Card */}
            <Card className="p-6">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                    <div className="space-y-1.5 min-w-0">
                        <div className="flex items-center gap-3 flex-wrap">
                            <h1 className="text-2xl font-bold tracking-tight truncate">
                                {appName}
                            </h1>
                            <Chip size="sm" variant="soft" color={currentStatus.color}>
                <span className="flex items-center gap-1.5">
                  {currentStatus.inProgress ? (
                      <Loader2 className="h-3 w-3 animate-spin"/>
                  ) : data.status === "running" || data.status === "active" ? (
                      <CheckCircle2 className="h-3 w-3"/>
                  ) : null}
                    {currentStatus.label}
                </span>
                            </Chip>
                        </div>
                        {/* <a
              href={data?.repo_url.replace(/\.git$/, "")}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-primary transition-colors"
            >
              <GitBranch className="h-4 w-4 shrink-0" />
              <span className="truncate">{repoSlug}</span>
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
            </a>{" "} */}
                    </div>

                    {data.container?.url && (
                        <a
                            href={data.container.url}
                            target="_blank"
                            rel="noreferrer"
                            className="shrink-0"
                        >
                            <Button>
                                <Globe className="mr-2 h-4 w-4"/>
                                Visit Live App
                                <ArrowUpRight className="ml-1.5 h-4 w-4"/>
                            </Button>
                        </a>
                    )}
                </div>
                <div className="flex gap-2">
                    <Button variant="secondary">Restart</Button>
                    <Button variant="outline">Start</Button>
                    <Button
                        onClick={() => {
                            // const res = stopContainerAction({
                            //   id: deploymentId,
                            //   containerName: data.container?.container_name ?? "",
                            // });
                            // console.log(res);
                        }}
                    >
                        Stop
                    </Button>
                    <Button variant="danger">Delete</Button>
                </div>
            </Card>

            {/* Live Endpoint Banner */}
            <Card className="p-5 bg-muted/10">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <div className="rounded-lg bg-primary/10 p-2.5 text-primary">
                            <Globe className="h-5 w-5"/>
                        </div>
                        <div>
                            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                                Public Endpoint
                            </p>
                            {data.container?.url ? (
                                <a
                                    href={data.container.url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-sm font-mono font-semibold text-primary hover:underline inline-flex items-center gap-1 mt-0.5"
                                >
                                    {data.container.url}
                                    <ArrowUpRight className="h-3.5 w-3.5"/>
                                </a>
                            ) : (
                                <p className="text-sm text-muted-foreground mt-0.5">
                                    Waiting for container port assignment...
                                </p>
                            )}
                        </div>
                    </div>

                    <div className="text-xs font-mono text-muted-foreground">
                        Deployment ID: <span className="text-foreground">{data.id}</span>
                    </div>
                </div>
            </Card>

            {/* Container & Network Specs Grid */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <Card className="p-5 space-y-2">
                    <div
                        className="flex items-center gap-2 text-xs font-medium text-muted-foreground uppercase tracking-wider">
                        <Container className="h-4 w-4 text-primary"/>
                        Container Name
                    </div>
                    <p className="font-mono text-sm font-semibold break-all">
                        {data?.container_name ?? "Pending..."}
                    </p>
                </Card>

                <Card className="p-5 space-y-2">
                    <div
                        className="flex items-center gap-2 text-xs font-medium text-muted-foreground uppercase tracking-wider">
                        <Layers className="h-4 w-4 text-primary"/>
                        Docker Image ID
                    </div>
                    <p className="font-mono text-sm font-semibold break-all">
                        {data?.container_id ?? "Building image..."}
                    </p>
                </Card>

                <Card className="p-5 space-y-2">
                    <div
                        className="flex items-center gap-2 text-xs font-medium text-muted-foreground uppercase tracking-wider">
                        <Server className="h-4 w-4 text-primary"/>
                        Port Mapping
                    </div>
                    <div className="flex items-center gap-2 font-mono text-sm font-semibold">
                        <Box className="h-4 w-4 text-muted-foreground"/>
                        <span>
              Host {data?.host_port ?? "—"} → Container {data.port}
            </span>
                    </div>
                </Card>
            </div>
        </div>
    );
};

export default DeploymentsDetails;
