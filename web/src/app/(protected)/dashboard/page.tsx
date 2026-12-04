import { auth } from "@/server/better-auth/auth";
import { Button, Card } from "@heroui/react";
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

const Dashboard = async () => {
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  if (!session?.user) {
    redirect("/auth/login");
  }

  return (
    <div className="w-full max-w-6xl mx-auto px-4 py-8 space-y-8">
      {/* Dashboard */}
      {/* <Link href={"/dashboard/projects/"}>Projects  <Link.Icon /></Link>
      <div>
        <Link href={"/dashboard/projects/new"}>Create Project  <Link.Icon /></Link>
      </div> */}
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
            {/* <Link.Icon className="ml-1.5" /> */}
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
          <p className="text-3xl font-bold mt-3">3 {/* {totalProjects} */}</p>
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
          <p className="text-3xl font-bold mt-3">3{/* {activeCount} */}</p>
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
          <p className="text-3xl font-bold mt-3">3{/* {buildingCount} */}</p>
          <p className="text-xs text-muted-foreground mt-1">
            Queued or building now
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
          <p className="text-3xl font-bold mt-3">3{/* {failedCount} */}</p>
          <p className="text-xs text-muted-foreground mt-1">
            Failed or crashed apps
          </p>
        </Card>
      </div>
    </div>
  );
};

export default Dashboard;
