import z from "zod";

export const project = z.object({
  name: z.string().min(4, { error: "Project name is required" }),
  repoUrl: z.url(),
  internalPort: z.number({ error: "Enter a valid port (e.g 3000)" }),
});

export type ProjectSchemaType = z.infer<typeof project>;
