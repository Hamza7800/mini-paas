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
  | "exited";

// Response data from POST /projects
export interface ProjectCreateData {
  id: string; // deployment_id
  project_id: string;
  name: string;
  repo_url: string;
  port: number;
  status: DeploymentStatus;
}

// Item returned by GET /projects
export interface ProjectSummary {
  id: string;
  name: string;
  repoUrl: string;
  internalPort: number;
  subdomain: string | null;
  createdAt: string;
  deploymentId: string | null;
  status: DeploymentStatus | null;
  hostPort: number | null;
}

// Item returned by GET /projects/{project_id}
export interface DeploymentItem {
  id: string;
  projectId: string;
  status: DeploymentStatus | null;
  containerName: string | null;
  hostPort: number | null;
  createdAt: string;
  updatedAt: string | null;
}
