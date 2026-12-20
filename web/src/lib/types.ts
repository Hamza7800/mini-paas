export interface ApiResponse<T> {
  success: boolean;
  message: string;
  data: T;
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
  port: number;
  status: DeploymentStatus;
}

// Response data from POST /projects/{project_id}/new-deployment
export interface NewDeploymentData {
  id: string;
  status: DeploymentStatus;
}

// Response data from POST /deployments/{id}/{stop,start,restart}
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

// Item returned by GET /projects and GET /projects/{project_id}/detail
export interface ProjectSummary {
  id: string;
  name: string;
  repoUrl: string;
  internalPort: number;
  subdomain: string | null;
  createdAt: string;
  activeDeploymentId: string | null;
  activeStatus: DeploymentStatus | null;
  deploymentId: string | null;
  latestDeploymentId: string | null;
  latestStatus: DeploymentStatus | null;
  status: DeploymentStatus | null;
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
