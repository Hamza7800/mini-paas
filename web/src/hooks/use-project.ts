// import {
//   createProject,
//   getAllProject,
//   getProjectDeployments,
//   stopContainer,
//   updateDeploymentStatus,
// } from "@/actions/projects";
import api from "@/lib/api-helper";
import {authClient} from "@/server/better-auth/auth-client";
import {ProjectSchemaType} from "@/zod-schema/project";
import {toast} from "@heroui/react";
import {useMutation, useQuery, useQueryClient} from "@tanstack/react-query";
import {project as projectSchema} from "@/zod-schema/project";
import {deploymentApi, projectApi} from "@/lib/api-services";

export const useProjects = () => {
    const {data, isPending} = authClient.useSession();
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
    });
};

export const useProjectDeployments = (id: string) => {
    return useQuery({
        queryKey: ["project-deployments", id],
        queryFn: async () => {
            const res = await projectApi.getDeployments(id);
            if (!res?.success) {
                throw new Error(res?.message);
            }
            return res.data;
        },
    });
};

export const useCreateProject = () => {
    //   const {data, isPending} = authClient.useSession();
    return useMutation({
        mutationFn: async (values: ProjectSchemaType) => {
            const parsed = projectSchema.safeParse(values);
            if (!parsed.success) {
                return {
                    success: false,
                    message: "Invalid Data",
                };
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
            toast(res.message, {variant: "success"});
        },
        onError: (error: Error) => {
            toast(error.message, {variant: "danger"});
        },
    });
};

// export const useUpdateStatus = () => {
//   const queryClient = useQueryClient();
//   return useMutation({
//     mutationFn: async ({
//       id,
//       status,
//       containerName,
//       port,
//     }: {
//       id: string;
//       status: string;
//       containerName: string | undefined;
//       port: string | undefined;
//     }) => {
//       const res = await updateDeploymentStatus(id, status, containerName, port);
//       if (!res.success) {
//         throw new Error(res.message);
//       }
//       return res;
//     },
//     onSuccess: () => {
//       queryClient.invalidateQueries({ queryKey: ["deployment-details"] });
//       queryClient.invalidateQueries({ queryKey: ["project-deployments"] });
//       queryClient.invalidateQueries({ queryKey: ["user-projects"] });
//     },
//     onError: () => {},
//   });
// };

// export const useStopContainer = () => {
//   const queryClient = useQueryClient();
//   return useMutation({
//     mutationFn: async ({
//       id,
//       containerName,
//     }: {
//       id: string;
//       containerName: string;
//     }) => {
//       const res = await stopContainer(id, containerName);
//       if (!res.success) {
//         throw new Error(res.message);
//       }
//       return res;
//     },
//     onSuccess: (res) => {
//       toast(res.message);
//       queryClient.invalidateQueries({ queryKey: ["deployment-details"] });
//       queryClient.invalidateQueries({ queryKey: ["project-deployments"] });
//       queryClient.invalidateQueries({ queryKey: ["user-projects"] });
//     },
//     onError: (error) => {
//       toast(error.message, {
//         variant: "danger",
//       });
//     },
//   });
// };

export const useDeploymentDetails = (deploymentId: string) => {
    return useQuery({
        queryKey: ["deployment-details", deploymentId],
        queryFn: () => deploymentApi.deploymentsDetails(deploymentId),
        refetchInterval: false,
    });
};

export const useNewDeployment = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async ({
                               projectId,
                               repoUrl
                           }: {
            projectId: string,
            repoUrl: string
        }) => {
            const res = await projectApi.newDeployment(projectId, {repo_url: repoUrl})
            return res.data
        },
        onSuccess: (_, id) => {
            void queryClient.invalidateQueries({
                queryKey: ["project-deployments", id],
            })
            toast("Deployment Created")
        },
        onError: () => {
            toast("Unable to create Deployment")

        }
    })
}