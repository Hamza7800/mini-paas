export interface ApiResponse<T> {
  success: boolean;
  message: string;
  data: T;
}

export type ProjectStack = "nextjs" | "react" | "nestjs" | "node" | "python";

export const STACK_LABELS: Record<ProjectStack, string> = {
  nextjs: "Next.js",
  react: "React",
  nestjs: "NestJS",
  node: "Node.js",
  python: "Python",
};

export function formatStackLabel(stack: string | null | undefined): string {
  if (!stack) return "Node.js";
  return STACK_LABELS[stack as ProjectStack] ?? stack;
}

export type DeploymentStatus =
  | "queued"
  | "cloning"
  | "running"
  | "building"
  | "deploying"
  | "active"
  | "failed"
  | "crashed"
  | "canceled"
  | "exited"
  | "stopped";

export const IN_PROGRESS_STATUSES: ReadonlySet<DeploymentStatus> = new Set([
  "queued",
  "cloning",
  "building",
  "deploying",
]);

export function isDeploymentInProgress(
  status: string | null | undefined
): boolean {
  if (!status) return false;
  return IN_PROGRESS_STATUSES.has(status as DeploymentStatus);
}

// Response data from POST /projects
export interface ProjectCreateData {
  id: string; // deployment_id
  project_id: string;
  name: string;
  repo_url: string;
  stack: ProjectStack;
  port: number;
  status: DeploymentStatus;
}

// Response data from POST /projects/{project_id}/new-deployment
export interface NewDeploymentData {
  id: string;
  status: DeploymentStatus;
}

// Response data from POST /deployments/{id}/{stop,start,restart,rollback}
export interface DeploymentActionResult {
  id: string;
  project_id: string;
  status: DeploymentStatus;
  is_active: boolean;
}

// Response data from POST /deployments/{id}/redeploy
export interface RedeployResult {
  id: string;
  project_id: string;
  status: DeploymentStatus;
}

// Response data from DELETE /deployments/{id}
export interface DeploymentDeleteResult {
  id: string;
  project_id: string;
  status: string;
}

// Response data from DELETE /projects/{id}
export interface ProjectDeleteResult {
  id: string;
  status: string;
}

// Response data from GET /deployments/{id}/logs
export interface DeploymentLogsData {
  kind: "build" | "runtime";
  logs: string;
  status: DeploymentStatus;
  containerStatus: string | null;
  available: boolean;
}

// Item returned by GET /projects and GET /projects/{project_id}/detail
export interface ProjectSummary {
  id: string;
  name: string;
  repoUrl: string;
  stack?: ProjectStack | string;
  internalPort: number;
  subdomain: string | null;
  createdAt: string;
  activeDeploymentId: string | null;
  activeStatus: DeploymentStatus | null;
  deploymentId: string | null;
  latestDeploymentId: string | null;
  latestStatus: DeploymentStatus | null;
  status: DeploymentStatus | null;
  needsRedeploy?: boolean;
  envCount?: number;
  hostPort: number | null;
}

// Item returned by GET /projects/{project_id}
export interface DeploymentItem {
  id: string;
  projectId: string;
  status: DeploymentStatus | null;
  hostPort: number | null;
  hasContainer: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string | null;
}

// Object returned by GET /deployments/{deployment_id}
export interface DeploymentDetail {
  id: string;
  deployment_number: number;
  project_id: string;
  project_name: string;
  repo_url: string;
  stack?: ProjectStack | string;
  internal_port: number;
  port: number;
  status: DeploymentStatus;
  has_container: boolean;
  host_port: number | null;
  subdomain: string | null;
  active_deployment_id: string | null;
  is_active: boolean;
  live_url: string | null;
  project_live_url: string | null;
  created_at: string;
  updated_at: string | null;
}

// Environment Variables types
export interface EnvVarItem {
  id: string;
  projectId: string;
  key: string;
  maskedValue: string;
  isSecret: boolean;
  createdAt: string;
  updatedAt: string | null;
}

export interface EnvVarListData {
  items: EnvVarItem[];
  needsRedeploy: boolean;
  hasDeployments: boolean;
}

export interface EnvVarDeleteData {
  id: string;
  needsRedeploy: boolean;
  hasDeployments: boolean;
}

export interface EnvVarRevealData {
  id: string;
  key: string;
  value: string;
}

export interface EnvVarInput {
  key: string;
  value: string;
  isSecret: boolean;
}
