"use server";

import { projectService } from "@/lib/api-services";
import { auth } from "@/server/better-auth/auth";
import { db } from "@/server/db";
import { deployments, projects } from "@/server/db/schema";
import {
  ProjectSchemaType,
  project as projectSchema,
} from "@/zod-schema/project";
import console from "console";
import { eq } from "drizzle-orm";
import { headers } from "next/headers";

export const createProject = async (values: ProjectSchemaType) => {
  try {
    const parsed = projectSchema.safeParse(values);
    if (!parsed.success) {
      return {
        success: false,
        message: "Invalid Data",
      };
    }

    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session?.user) {
      return {
        success: false,
        message: "Please login to create a project or deployment",
      };
    }

    const { name, repoUrl, internalPort } = parsed.data;

    const [project] = await db
      .insert(projects)
      .values({
        userId: session.user.id,
        name,
        repoUrl,
        internalPort,
      })
      .returning({ id: projects.id });

    const [deployment] = await db
      .insert(deployments)
      .values({
        projectId: project.id,
        status: "queued",
      })
      .returning({ id: deployments.id, status: deployments.status });

    const depPayload = {
      id: deployment.id,
      status: deployment.status,
      repo_url: repoUrl,
      port: internalPort,
    };

    const res = await projectService.createDeployment(depPayload);

    return {
      success: true,
      message: "Project Created Successfully",
      data: {
        // id: res.id,
        // repoUrl: res.repo_url,
        // port: res.port,
        // status: res.status,
        ...depPayload,
        name,
      },
    };
  } catch (error) {
    console.log(error);
    return {
      success: false,
      message: "Unable to Create Project ",
    };
  }
};

export const getAllProject = async () => {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session?.user) {
      return {
        success: false,
        message: "Please login to create a project or deployment",
      };
    }

    const userProjects = await db
      .select({
        id: projects.id,
        name: projects.name,
        repoUrl: projects.repoUrl,
        internalPort: projects.internalPort,
        subdomain: projects.subdomain,
        createdAt: projects.createdAt,

        deploymentId: deployments.id,
        status: deployments.status,
        hostPort: deployments.host_port,
      })
      .from(projects)
      .leftJoin(deployments, eq(projects.id, deployments.projectId))
      .where(eq(projects.userId, session.user.id));

    console.log(userProjects);

    return {
      success: true,
      message: "User Projects",
      data: userProjects,
    };
  } catch (error) {
    return {
      success: false,
      message: "Unable to get User Projects",
      data: [],
    };
  }
};
