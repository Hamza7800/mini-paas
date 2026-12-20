import api from "@/lib/api-helper";
import {
  ApiResponse,
  DeploymentActionResult,
  DeploymentDetail,
  DeploymentItem,
  NewDeploymentData,
  ProjectCreateData,
  ProjectStack,
  ProjectSummary,
  RedeployResult,
} from "./types";

export const projectApi = {
  create: (values: {
    name: string;
    repoUrl: string;
    stack: ProjectStack;
    internalPort: number;
  }) => api.post<never, ApiResponse<ProjectCreateData>>("/projects", values),

  list: () => api.get<never, ApiResponse<ProjectSummary[]>>("/projects"),

  getDetail: (projectId: string) =>
    api.get<never, ApiResponse<ProjectSummary>>(
      `/projects/${projectId}/detail`
    ),

  getDeployments: (projectId: string) =>
    api.get<never, ApiResponse<DeploymentItem[]>>(`/projects/${projectId}`),

  newDeployment: (projectId: string, values?: { repo_url?: string }) =>
    api.post<never, ApiResponse<NewDeploymentData>>(
      `/projects/${projectId}/new-deployment`,
      values ?? {}
    ),
};

export const deploymentApi = {
  deploymentsDetails: (id: string) =>
    api.get<never, DeploymentDetail>(`/deployments/${id}`),

  stop: (id: string) =>
    api.post<never, ApiResponse<DeploymentActionResult>>(
      `/deployments/${id}/stop`
    ),

  start: (id: string) =>
    api.post<never, ApiResponse<DeploymentActionResult>>(
      `/deployments/${id}/start`
    ),

  restart: (id: string) =>
    api.post<never, ApiResponse<DeploymentActionResult>>(
      `/deployments/${id}/restart`
    ),

  redeploy: (id: string) =>
    api.post<never, ApiResponse<RedeployResult>>(`/deployments/${id}/redeploy`),
};
