"use server";

import { projectService } from "@/lib/api-services";
import { auth } from "@/server/better-auth/auth";
import { db } from "@/server/db";
import { deployments, DeploymentStatus, projects } from "@/server/db/schema";
import {
  ProjectSchemaType,
  project as projectSchema,
} from "@/zod-schema/project";
import console from "console";
import { and, desc, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { deploymentService } from "../lib/api-services";

// export const createProject = async (values: ProjectSchemaType) => {
//   try {
//     const parsed = projectSchema.safeParse(values);
//     if (!parsed.success) {
//       return {
//         success: false,
//         message: "Invalid Data",
//       };
//     }

//     const session = await auth.api.getSession({
//       headers: await headers(),
//     });

//     if (!session?.user) {
//       return {
//         success: false,
//         message: "Please login to create a project or deployment",
//       };
//     }

//     const { name, repoUrl, internalPort } = parsed.data;

//     const [project] = await db
//       .insert(projects)
//       .values({
//         userId: session.user.id,
//         name,
//         repoUrl,
//         internalPort,
//       })
//       .returning({ id: projects.id });

//     const [deployment] = await db
//       .insert(deployments)
//       .values({
//         projectId: project.id,
//         status: "queued",
//       })
//       .returning({ id: deployments.id, status: deployments.status });

//     const depPayload = {
//       id: deployment.id,
//       status: deployment.status,
//       repo_url: repoUrl,
//       port: internalPort,
//     };

//     const res = await projectService.createDeployment(depPayload);

//     return {
//       success: true,
//       message: "Project Created Successfully",
//       data: {
//         // id: res.id,
//         // repoUrl: res.repo_url,
//         // port: res.port,
//         // status: res.status,
//         ...depPayload,
//         name,
//       },
//     };
//   } catch (error) {
//     console.log(error);
//     return {
//       success: false,
//       message: "Unable to Create Project ",
//     };
//   }
// };

// export const getAllProject = async () => {
//   try {
//     const session = await auth.api.getSession({
//       headers: await headers(),
//     });

//     if (!session?.user) {
//       return {
//         success: false,
//         message: "Please login to create a project or deployment",
//       };
//     }

//     const userProjects = await db
//       .select({
//         id: projects.id,
//         name: projects.name,
//         repoUrl: projects.repoUrl,
//         internalPort: projects.internalPort,
//         subdomain: projects.subdomain,
//         createdAt: projects.createdAt,

//         deploymentId: deployments.id,
//         status: deployments.status,
//         hostPort: deployments.host_port,
//       })
//       .from(projects)
//       .leftJoin(deployments, eq(projects.id, deployments.projectId))
//       .where(eq(projects.userId, session.user.id));

//     return {
//       success: true,
//       message: "User Projects",
//       data: userProjects,
//     };
//   } catch (error) {
//     return {
//       success: false,
//       message: "Unable to get User Projects",
//       data: [],
//     };
//   }
// };

// export const getProjectDeployments = async (id: string) => {
//   try {
//     const session = await auth.api.getSession({
//       headers: await headers(),
//     });

//     if (!session?.user) {
//       return {
//         success: false,
//         message: "Please login to create a project or deployment",
//       };
//     }

//     const [project] = await db
//       .select({ id: projects.id })
//       .from(projects)
//       .where(and(eq(projects.id, id), eq(projects.userId, session.user.id)))
//       .limit(1);

//     if (!project) {
//       return {
//         success: false,
//         message: "Project not found or unauthorized",
//       };
//     }

//     const projectDeployments = await db
//       .select()
//       .from(deployments)
//       .where(eq(deployments.projectId, project.id))
//       .orderBy(desc(deployments.createdAt));

//     return {
//       success: true,
//       message: "Deployments",
//       data: projectDeployments,
//     };
//   } catch (error) {
//     return {
//       success: false,
//       message: "Unable to get Project Deployments",
//       data: [],
//     };
//   }
// };

// export const updateDeploymentStatus = async (
//   id: string,
//   status: string,
//   containerName: string | undefined,
//   port: string | undefined
// ) => {
//   try {
//     const session = await auth.api.getSession({
//       headers: await headers(),
//     });

//     if (!session?.user) {
//       return {
//         success: false,
//         message: "Please login to create a project or deployment",
//       };
//     }

//     const [updated] = await db
//       .update(deployments)
//       .set({
//         status: status as DeploymentStatus,
//         containerName,
//         hostPort: Number(port ?? 3000),
//       })
//       .where(eq(deployments.id, id))
//       .returning();

//     return {
//       success: true,
//       message: "Deployment Updated",
//       data: updated,
//     };
//   } catch (error) {
//     return {
//       success: false,
//       message: "Unable to get User Projects",
//       data: null,
//     };
//   }
// };

// export const stopContainer = async (id: string, containerName: string) => {
//   try {
//     const session = await auth.api.getSession({
//       headers: await headers(),
//     });

//     if (!session?.user) {
//       return {
//         success: false,
//         message: "Please login to create a project or deployment",
//       };
//     }

//     const res = await deploymentService.stopContainer(containerName);
//     console.log(res);
//     if (!res.id) {
//       return {
//         success: false,
//         message: "Unable to stop container",
//         data: null,
//       };
//     }

//     const [updated] = await db
//       .update(deployments)
//       .set({
//         status: res.status as DeploymentStatus,
//         containerName,
//       })
//       .where(eq(deployments.id, id))
//       .returning();
//     console.log(updated);
//     return {
//       success: true,
//       message: "Deployment Stopped",
//       data: updated,
//     };
//   } catch (error) {
//     return {
//       success: false,
//       message: "Unable to stop container",
//       data: null,
//     };
//   }
// };
