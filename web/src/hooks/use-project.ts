import { createProject, getAllProject } from "@/actions/projects";
import { authClient } from "@/server/better-auth/auth-client";
import { ProjectSchemaType } from "@/zod-schema/project";
import { toast } from "@heroui/react";
import { useMutation, useQuery } from "@tanstack/react-query";

export const useProjects = () => {
  const { data, isPending } = authClient.useSession();
  return useQuery({
    queryKey: ["user-projects", data?.user.id],
    queryFn: async () => {
      const res = await getAllProject();
      if (!res.success) {
        throw new Error(res.message);
      }
      return res;
    },
    // enabled: !!isPending,
  });
};
export const useCreateProject = () => {
  return useMutation({
    mutationFn: async (values: ProjectSchemaType) => {
      const res = await createProject(values);
      if (!res.success) {
        throw new Error(res.message);
      }
      return res;
    },
    onSuccess: (res) => {
      toast(res.message, { variant: "success" });
    },
    onError: (error: Error) => {
      toast(error.message, { variant: "danger" });
    },
  });
};
