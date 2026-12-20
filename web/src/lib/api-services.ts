import api from "@/lib/api-helper";
import {
  ApiResponse,
  DeploymentDetail,
  DeploymentItem,
  NewDeploymentData,
  ProjectCreateData,
  ProjectSummary,
} from "./types";

export const projectApi = {
  create: (values: { name: string; repoUrl: string; internalPort: number }) =>
    api.post<never, ApiResponse<ProjectCreateData>>("/projects", values),

  list: () => api.get<never, ApiResponse<ProjectSummary[]>>("/projects"),

  getDetail: (projectId: string) =>
    api.get<never, ApiResponse<ProjectSummary>>(`/projects/${projectId}/detail`),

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
};
