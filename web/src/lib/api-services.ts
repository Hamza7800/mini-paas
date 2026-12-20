import api from "@/lib/api-helper";
import {
  ApiResponse,
  DeploymentActionResult,
  DeploymentDeleteResult,
  DeploymentDetail,
  DeploymentItem,
  DeploymentLogsData,
  EnvVarDeleteData,
  EnvVarInput,
  EnvVarListData,
  EnvVarRevealData,
  NewDeploymentData,
  ProjectCreateData,
  ProjectDeleteResult,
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

  delete: (projectId: string) =>
    api.delete<never, ApiResponse<ProjectDeleteResult>>(
      `/projects/${projectId}`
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

  rollback: (id: string) =>
    api.post<never, ApiResponse<DeploymentActionResult>>(
      `/deployments/${id}/rollback`
    ),

  delete: (id: string) =>
    api.delete<never, ApiResponse<DeploymentDeleteResult>>(
      `/deployments/${id}`
    ),

  getLogs: (id: string, kind: "build" | "runtime", tail = 500) =>
    api.get<never, ApiResponse<DeploymentLogsData>>(
      `/deployments/${id}/logs?kind=${kind}&tail=${tail}`
    ),
};

export const envVarApi = {
  list: (projectId: string) =>
    api.get<never, ApiResponse<EnvVarListData>>(`/projects/${projectId}/env`),

  create: (projectId: string, payload: EnvVarInput) =>
    api.post<never, ApiResponse<EnvVarListData>>(
      `/projects/${projectId}/env`,
      payload
    ),

  bulkUpsert: (projectId: string, items: EnvVarInput[]) =>
    api.post<never, ApiResponse<EnvVarListData>>(
      `/projects/${projectId}/env/bulk`,
      { items }
    ),

  reveal: (projectId: string, envId: string) =>
    api.get<never, ApiResponse<EnvVarRevealData>>(
      `/projects/${projectId}/env/${envId}/reveal`
    ),

  update: (
    projectId: string,
    envId: string,
    payload: { key?: string; value?: string; isSecret?: boolean }
  ) =>
    api.patch<never, ApiResponse<EnvVarListData>>(
      `/projects/${projectId}/env/${envId}`,
      payload
    ),

  delete: (projectId: string, envId: string) =>
    api.delete<never, ApiResponse<EnvVarDeleteData>>(
      `/projects/${projectId}/env/${envId}`
    ),
};
