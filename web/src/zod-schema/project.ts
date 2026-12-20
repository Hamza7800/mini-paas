import z from "zod";

export const projectStackValues = [
  "nextjs",
  "react",
  "nestjs",
  "node",
  "python",
] as const;

export const project = z.object({
  stack: z.enum(projectStackValues, {
    error: "Please select a stack first",
  }),
  name: z
    .string()
    .trim()
    .min(3, { error: "Project name must be at least 3 characters" })
    .max(100, { error: "Project name must be under 100 characters" }),
  repoUrl: z
    .url({ error: "Enter a valid public GitHub repository URL" })
    .regex(
      /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?\/?$/,
      {
        error:
          "Enter a valid GitHub repository URL (https://github.com/username/repo)",
      }
    ),
  internalPort: z
    .number({ error: "Enter a valid port (e.g. 3000)" })
    .int()
    .min(1, { error: "Port must be between 1 and 65535" })
    .max(65535, { error: "Port must be between 1 and 65535" }),
});

export type ProjectSchemaType = z.infer<typeof project>;
