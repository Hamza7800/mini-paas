import z from "zod";

export const project = z.object({
  name: z.string().min(3, { error: "Project name must be at least 3 characters" }),
  repoUrl: z.url({ error: "Enter a valid GitHub repository URL" }),
  internalPort: z
    .number({ error: "Enter a valid port (e.g. 3000)" })
    .int()
    .min(1, { error: "Port must be between 1 and 65535" })
    .max(65535, { error: "Port must be between 1 and 65535" }),
});

export type ProjectSchemaType = z.infer<typeof project>;
