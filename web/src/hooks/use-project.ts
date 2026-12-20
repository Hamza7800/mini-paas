import { authClient } from "@/server/better-auth/auth-client";
import { deploymentApi, projectApi } from "@/lib/api-services";
import { isDeploymentInProgress } from "@/lib/types";
import { project as projectSchema, ProjectSchemaType } from "@/zod-schema/project";
import { toast } from "@heroui/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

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
      void queryClient.invalidateQueries({
        queryKey: ["project-deployments", variables.projectId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["project-detail", variables.projectId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["user-projects"],
      });
      toast("New deployment queued", { variant: "success" });
    },
    onError: (error: Error) => {
      toast(error.message || "Unable to create deployment", {
        variant: "danger",
      });
    },
  });
};
