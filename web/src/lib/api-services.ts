import api from "@/lib/api-helper";
import type { DeploymentStatus } from "@/server/db/schema";

type DepPayload = {
  id: string;
  status: DeploymentStatus | null;
  repo_url: string;
  port: number;
};

type ResponseData = {
  id: string;
  repo_url: string;
  port: string;
  status: string;
};

export const projectService = {
  createDeployment: (payload: DepPayload): Promise<ResponseData> =>
    api.post("/deploy", payload),
};

export interface DeploymentDetails {
  id: string;
  repo_url: string;
  port: string;
  status: string;
  container?: {
    container_name?: string;
    image_tag?: string;
    host_port?: string | number;
    url?: string;
  };
}

export type ContainerData = {
  id: string;
  name: string;
  image: string[];
  ports: any;
  status: string;
};

export const deploymentService = {
  deploymentDetails: (id: string) =>
    api.get<never, DeploymentDetails>(`/deployments/${id}`),

  stopContainer: (containerName: string): Promise<ContainerData> =>
    api.post(`/containers/${containerName}/stop`),
};
