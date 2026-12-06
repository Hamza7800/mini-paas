import api from "@/lib/api-helper";
import {
  ApiResponse,
  DeploymentItem,
  ProjectCreateData,
  ProjectSummary,
} from "./types";

export const projectApi = {
  create: (values: { name: string; repoUrl: string; internalPort: number }) =>
    api.post<never, ApiResponse<ProjectCreateData>>("/projects", values),

  list: () => api.get<never, ApiResponse<ProjectSummary[]>>("/projects"),

  getDeployments: (projectId: string) =>
    api.get<never, ApiResponse<DeploymentItem[]>>(`/projects/${projectId}`),
};

export const deploymentApi = {
  deploymentsDetails: (id: string) => api.get<never, any>(`/deployments/${id}`),
  // stopContainer: (containerName: string): Promise<ContainerData> =>
  //   api.post(`/containers/${containerName}/stop`),
};
