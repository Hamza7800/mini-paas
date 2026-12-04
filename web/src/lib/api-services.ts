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
