import { authClient } from "@/server/better-auth/auth-client";
import { deploymentApi, envVarApi, projectApi } from "@/lib/api-services";
import { EnvVarInput, isDeploymentInProgress } from "@/lib/types";
import {
  project as projectSchema,
  ProjectSchemaType,
} from "@/zod-schema/project";
import { toast } from "@heroui/react";
import {
  QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

function invalidateAllDeploymentCaches(
  queryClient: QueryClient,
  projectId?: string
) {
  void queryClient.invalidateQueries({ queryKey: ["deployment-details"] });
  void queryClient.invalidateQueries({ queryKey: ["deployment-logs"] });
  if (projectId) {
    void queryClient.invalidateQueries({
      queryKey: ["project-deployments", projectId],
    });
    void queryClient.invalidateQueries({
      queryKey: ["project-detail", projectId],
    });
    void queryClient.invalidateQueries({
      queryKey: ["project-env", projectId],
    });
  } else {
    void queryClient.invalidateQueries({ queryKey: ["project-deployments"] });
    void queryClient.invalidateQueries({ queryKey: ["project-detail"] });
    void queryClient.invalidateQueries({ queryKey: ["project-env"] });
  }
  void queryClient.invalidateQueries({ queryKey: ["user-projects"] });
}

export const useProjects = () => {
  const { data, isPending } = authClient.useSession();
  return useQuery({
    queryKey: ["user-projects", data?.user.id],
    queryFn: async () => {
      const res = await projectApi.list();
      if (!res.success) {
        throw new Error(res.message);
      }
      return res;
    },
    enabled: Boolean(!isPending),
    refetchInterval: (query) => {
      const projects = query.state.data?.data ?? [];
      const anyBuilding = projects.some((p) =>
        isDeploymentInProgress(p.latestStatus ?? p.status)
      );
      return anyBuilding ? 5000 : false;
    },
  });
};

export const useProjectDetail = (projectId: string) => {
  return useQuery({
    queryKey: ["project-detail", projectId],
    queryFn: async () => {
      const res = await projectApi.getDetail(projectId);
      if (!res.success) {
        throw new Error(res.message);
      }
      return res.data;
    },
    enabled: Boolean(projectId),
    refetchInterval: (query) => {
      const proj = query.state.data;
      return isDeploymentInProgress(proj?.latestStatus ?? proj?.status)
        ? 4000
        : false;
    },
  });
};

export const useProjectDeployments = (projectId: string) => {
  return useQuery({
    queryKey: ["project-deployments", projectId],
    queryFn: async () => {
      const res = await projectApi.getDeployments(projectId);
      if (!res?.success) {
        throw new Error(res?.message);
      }
      return res.data;
    },
    enabled: Boolean(projectId),
    refetchInterval: (query) => {
      const deployments = query.state.data ?? [];
      return deployments.some((d) => isDeploymentInProgress(d.status))
        ? 4000
        : false;
    },
  });
};

export const useCreateProject = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (values: ProjectSchemaType) => {
      const parsed = projectSchema.safeParse(values);
      if (!parsed.success) {
        throw new Error("Please enter valid project details");
      }

      const res = await projectApi.create({
        name: parsed.data.name,
        repoUrl: parsed.data.repoUrl,
        stack: parsed.data.stack,
        internalPort: parsed.data.internalPort,
      });

      if (!res.success) {
        throw new Error(res.message);
      }

      return res;
    },
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["user-projects"] });
      toast(res.message, { variant: "success" });
    },
    onError: (error: Error) => {
      toast(error.message, { variant: "danger" });
    },
  });
};

export const useDeleteProject = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (projectId: string) => {
      const res = await projectApi.delete(projectId);
      if (!res.success) {
        throw new Error(res.message);
      }
      return res;
    },
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["user-projects"] });
      toast(res.message, { variant: "success" });
    },
    onError: (error: Error) => {
      toast(error.message || "Unable to delete project", {
        variant: "danger",
      });
    },
  });
};

export const useDeploymentDetails = (deploymentId: string) => {
  return useQuery({
    queryKey: ["deployment-details", deploymentId],
    queryFn: () => deploymentApi.deploymentsDetails(deploymentId),
    enabled: Boolean(deploymentId),
    refetchInterval: (query) => {
      const dep = query.state.data;
      return isDeploymentInProgress(dep?.status) ? 4000 : false;
    },
  });
};

export const useDeploymentLogs = (
  deploymentId: string,
  kind: "build" | "runtime",
  options?: { enabled?: boolean; livePoll?: boolean }
) => {
  const enabled = options?.enabled ?? true;
  const livePoll = options?.livePoll ?? false;
  return useQuery({
    queryKey: ["deployment-logs", deploymentId, kind],
    queryFn: async () => {
      const res = await deploymentApi.getLogs(deploymentId, kind, 600);
      if (!res.success) {
        throw new Error(res.message);
      }
      return res.data;
    },
    enabled: Boolean(deploymentId && enabled),
    refetchInterval: livePoll ? 3500 : false,
  });
};

export const useNewDeployment = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      projectId,
      repoUrl,
    }: {
      projectId: string;
      repoUrl?: string;
    }) => {
      const res = await projectApi.newDeployment(
        projectId,
        repoUrl ? { repo_url: repoUrl } : undefined
      );
      if (!res.success) {
        throw new Error(res.message);
      }
      return res.data;
    },
    onSuccess: (_, variables) => {
      invalidateAllDeploymentCaches(queryClient, variables.projectId);
      toast("Redeployment started", { variant: "success" });
    },
    onError: (error: Error) => {
      toast(error.message || "Unable to trigger deployment", {
        variant: "danger",
      });
    },
  });
};

export const useStopDeployment = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (deploymentId: string) => {
      const res = await deploymentApi.stop(deploymentId);
      if (!res.success) {
        throw new Error(res.message);
      }
      return res;
    },
    onSuccess: (res) => {
      invalidateAllDeploymentCaches(queryClient, res.data.project_id);
      toast(res.message, { variant: "success" });
    },
    onError: (error: Error) => {
      toast(error.message || "Unable to stop application", {
        variant: "danger",
      });
    },
  });
};

export const useStartDeployment = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (deploymentId: string) => {
      const res = await deploymentApi.start(deploymentId);
      if (!res.success) {
        throw new Error(res.message);
      }
      return res;
    },
    onSuccess: (res) => {
      invalidateAllDeploymentCaches(queryClient, res.data.project_id);
      toast(res.message, { variant: "success" });
    },
    onError: (error: Error) => {
      toast(error.message || "Unable to start application", {
        variant: "danger",
      });
    },
  });
};

export const useRestartDeployment = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (deploymentId: string) => {
      const res = await deploymentApi.restart(deploymentId);
      if (!res.success) {
        throw new Error(res.message);
      }
      return res;
    },
    onSuccess: (res) => {
      invalidateAllDeploymentCaches(queryClient, res.data.project_id);
      toast(res.message, { variant: "success" });
    },
    onError: (error: Error) => {
      toast(error.message || "Unable to restart application", {
        variant: "danger",
      });
    },
  });
};

export const useRedeployDeployment = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (deploymentId: string) => {
      const res = await deploymentApi.redeploy(deploymentId);
      if (!res.success) {
        throw new Error(res.message);
      }
      return res;
    },
    onSuccess: (res) => {
      invalidateAllDeploymentCaches(queryClient, res.data.project_id);
      toast(res.message, { variant: "success" });
    },
    onError: (error: Error) => {
      toast(error.message || "Unable to redeploy application", {
        variant: "danger",
      });
    },
  });
};

export const useRollbackDeployment = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (deploymentId: string) => {
      const res = await deploymentApi.rollback(deploymentId);
      if (!res.success) {
        throw new Error(res.message);
      }
      return res;
    },
    onSuccess: (res) => {
      invalidateAllDeploymentCaches(queryClient, res.data.project_id);
      toast(res.message, { variant: "success" });
    },
    onError: (error: Error) => {
      toast(error.message || "Unable to roll back deployment", {
        variant: "danger",
      });
    },
  });
};

export const useDeleteDeployment = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (deploymentId: string) => {
      const res = await deploymentApi.delete(deploymentId);
      if (!res.success) {
        throw new Error(res.message);
      }
      return res;
    },
    onSuccess: (res) => {
      invalidateAllDeploymentCaches(queryClient, res.data.project_id);
      toast(res.message, { variant: "success" });
    },
    onError: (error: Error) => {
      toast(error.message || "Unable to delete deployment", {
        variant: "danger",
      });
    },
  });
};

// Environment Variable Hooks
export const useProjectEnvVars = (projectId: string) => {
  return useQuery({
    queryKey: ["project-env", projectId],
    queryFn: async () => {
      const res = await envVarApi.list(projectId);
      if (!res.success) {
        throw new Error(res.message);
      }
      return res.data;
    },
    enabled: Boolean(projectId),
  });
};

export const useCreateEnvVar = (projectId: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: EnvVarInput) => {
      const res = await envVarApi.create(projectId, payload);
      if (!res.success) {
        throw new Error(res.message);
      }
      return res;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["project-env", projectId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["project-detail", projectId],
      });
      void queryClient.invalidateQueries({ queryKey: ["user-projects"] });
    },
    onError: (error: Error) => {
      toast(error.message || "Unable to save environment variable", {
        variant: "danger",
      });
    },
  });
};

export const useBulkUpsertEnvVars = (projectId: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (items: EnvVarInput[]) => {
      const res = await envVarApi.bulkUpsert(projectId, items);
      if (!res.success) {
        throw new Error(res.message);
      }
      return res;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["project-env", projectId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["project-detail", projectId],
      });
      void queryClient.invalidateQueries({ queryKey: ["user-projects"] });
    },
    onError: (error: Error) => {
      toast(error.message || "Unable to import environment variables", {
        variant: "danger",
      });
    },
  });
};

export const useUpdateEnvVar = (projectId: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      envId,
      payload,
    }: {
      envId: string;
      payload: { key?: string; value?: string; isSecret?: boolean };
    }) => {
      const res = await envVarApi.update(projectId, envId, payload);
      if (!res.success) {
        throw new Error(res.message);
      }
      return res;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["project-env", projectId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["project-detail", projectId],
      });
      void queryClient.invalidateQueries({ queryKey: ["user-projects"] });
    },
    onError: (error: Error) => {
      toast(error.message || "Unable to update environment variable", {
        variant: "danger",
      });
    },
  });
};

export const useDeleteEnvVar = (projectId: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (envId: string) => {
      const res = await envVarApi.delete(projectId, envId);
      if (!res.success) {
        throw new Error(res.message);
      }
      return res;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["project-env", projectId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["project-detail", projectId],
      });
      void queryClient.invalidateQueries({ queryKey: ["user-projects"] });
    },
    onError: (error: Error) => {
      toast(error.message || "Unable to delete environment variable", {
        variant: "danger",
      });
    },
  });
};

export const useRevealEnvVar = (projectId: string) => {
  return useMutation({
    mutationFn: async (envId: string) => {
      const res = await envVarApi.reveal(projectId, envId);
      if (!res.success) {
        throw new Error(res.message);
      }
      return res.data;
    },
    onError: (error: Error) => {
      toast(error.message || "Unable to decrypt environment variable", {
        variant: "danger",
      });
    },
  });
};
