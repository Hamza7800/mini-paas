"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "nextjs-toploader/app";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  GitBranch,
  Info,
  Loader2,
  Rocket,
} from "lucide-react";
import {
  Button,
  Card,
  Chip,
  FieldError,
  Input,
  Label,
  TextField,
} from "@heroui/react";
import { useCreateProject } from "@/hooks/use-project";
import type { ProjectStack } from "@/lib/types";
import { project, ProjectSchemaType } from "@/zod-schema/project";

interface StackOption {
  id: ProjectStack;
  name: string;
  tagline: string;
  detectedBy: string;
  defaultPort: number;
  icon: React.ReactNode;
}

const STACK_OPTIONS: StackOption[] = [
  {
    id: "nextjs",
    name: "Next.js",
    tagline: "App Router & Pages Router full-stack apps",
    detectedBy: "next in package.json",
    defaultPort: 3000,
    icon: (
      <svg viewBox="0 0 24 24" className="h-5 w-5 fill-current" aria-hidden="true">
        <path d="M12 2C6.477 2 2 6.477 2 12s4.477 10 10 10 10-4.477 10-10S17.523 2 12 2Zm4.5 14.79L9.82 8.2H8.2v7.6h1.38v-5.64l5.82 7.52c.39-.26.76-.56 1.1-.89ZM14.45 8.2h1.35v5.4h-1.35V8.2Z" />
      </svg>
    ),
  },
  {
    id: "react",
    name: "React",
    tagline: "Vite & Create React App single-page apps",
    detectedBy: "react + build script",
    defaultPort: 3000,
    icon: (
      <svg
        viewBox="0 0 24 24"
        className="h-5 w-5 stroke-current fill-none"
        strokeWidth="1.7"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="1.8" className="fill-current stroke-none" />
        <ellipse cx="12" cy="12" rx="9" ry="3.8" />
        <ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(60 12 12)" />
        <ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(120 12 12)" />
      </svg>
    ),
  },
  {
    id: "nestjs",
    name: "NestJS",
    tagline: "Modular TypeScript backend & REST APIs",
    detectedBy: "@nestjs/core in package.json",
    defaultPort: 3000,
    icon: (
      <svg
        viewBox="0 0 24 24"
        className="h-5 w-5 stroke-current fill-none"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M12 3l7 4v5c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V7l7-4z" />
        <path d="M9.5 15V9l5 6V9" />
      </svg>
    ),
  },
  {
    id: "node",
    name: "Node.js Server",
    tagline: "Express, Fastify, Hono, or custom HTTP APIs",
    detectedBy: "package.json + start script",
    defaultPort: 3000,
    icon: (
      <svg
        viewBox="0 0 24 24"
        className="h-5 w-5 stroke-current fill-none"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M12 2.5 20 7v10l-8 4.5L4 17V7l8-4.5Z" />
        <path d="M9.5 9.5v5l5-2.5-5-2.5Z" />
      </svg>
    ),
  },
  {
    id: "python",
    name: "Python",
    tagline: "FastAPI, Flask, Django, or Python web services",
    detectedBy: "requirements.txt / pyproject.toml",
    defaultPort: 8000,
    icon: (
      <svg
        viewBox="0 0 24 24"
        className="h-5 w-5 stroke-current fill-none"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M12 3c-3.5 0-4 1.2-4 3v2h4.5v1H6.5C4.5 9 3.5 10.5 3.5 12.5S4.5 16 6.5 16H8v-2c0-1.5 1.2-2.5 2.8-2.5h4.4c1.3 0 2.3-1 2.3-2.3V6c0-1.8-1.5-3-5.5-3Z" />
        <path d="M12 21c3.5 0 4-1.2 4-3v-2h-4.5v-1h6c2 0 3-1.5 3-3.5S19.5 8 17.5 8H16v2c0 1.5-1.2 2.5-2.8 2.5H8.8c-1.3 0-2.3 1-2.3 2.3V18c0 1.8 1.5 3 5.5 3Z" />
      </svg>
    ),
  },
];

function extractRepoNameFromGithubUrl(url: string): string | null {
  const match = url
    .trim()
    .match(/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/);
  if (!match) return null;
  const slug = match[1].toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
  return slug.length >= 3 ? slug : null;
}

export default function CreateProject() {
  const router = useRouter();
  const { mutate, isPending } = useCreateProject();
  const [selectedStack, setSelectedStack] = useState<ProjectStack | null>(null);
  const [nameManuallyEdited, setNameManuallyEdited] = useState(false);
  const [portManuallyEdited, setPortManuallyEdited] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const form = useForm<ProjectSchemaType>({
    resolver: zodResolver(project),
    defaultValues: {
      stack: "nextjs",
      name: "",
      repoUrl: "",
      internalPort: 3000,
    },
    mode: "onTouched",
  });

  const activeStackOption = STACK_OPTIONS.find((s) => s.id === selectedStack);

  const handleSelectStack = (option: StackOption) => {
    setSelectedStack(option.id);
    setValidationError(null);
    form.setValue("stack", option.id, { shouldValidate: true });
    if (!portManuallyEdited) {
      form.setValue("internalPort", option.defaultPort, {
        shouldValidate: true,
      });
    }
  };

  const onSubmit = (values: ProjectSchemaType) => {
    if (!selectedStack) {
      setValidationError("Please choose a stack above before deploying.");
      return;
    }

    setValidationError(null);
    mutate(
      { ...values, stack: selectedStack },
      {
        onSuccess: (res) => {
          form.reset();
          if (res.data?.id) {
            router.push(`/dashboard/projects/deployments/${res.data.id}`);
          }
          router.refresh();
        },
        onError: (err) => {
          setValidationError(
            err.message ||
              "Unsupported project: please add a valid public repository for the selected stack."
          );
        },
      }
    );
  };

  return (
    <div className="w-full max-w-4xl mx-auto px-4 py-8 space-y-6">
      <div>
        <Link
          href="/dashboard/projects"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Projects
        </Link>
      </div>

      {/* Page Heading & Portfolio Notice */}
      <div className="space-y-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Deploy a New Project
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Select your framework stack and connect a public GitHub repository
            to generate an isolated container build.
          </p>
        </div>

        <div className="rounded-lg border border-primary/25 bg-primary/5 px-4 py-3 flex items-start gap-3 text-xs">
          <Info className="h-4 w-4 text-primary shrink-0 mt-0.5" />
          <p className="text-muted-foreground leading-relaxed">
            <span className="font-semibold text-foreground">
              Portfolio Project Notice:
            </span>{" "}
            Mini-PaaS deploys{" "}
            <span className="font-semibold text-foreground">
              public GitHub repositories
            </span>{" "}
            only. Before queuing a build, we inspect the repository to verify it
            matches your selected stack.
          </p>
        </div>
      </div>

      {/* Step 1: Stack Picker Grid */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
            1. Select Your Stack
          </h2>
          {activeStackOption && (
            <Chip size="sm" variant="soft" color="accent">
              Selected: {activeStackOption.name}
            </Chip>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {STACK_OPTIONS.map((option) => {
            const isSelected = selectedStack === option.id;
            return (
              <button
                key={option.id}
                type="button"
                disabled={isPending}
                onClick={() => handleSelectStack(option)}
                className={`text-left rounded-xl border p-4 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  isSelected
                    ? "border-primary bg-primary/5 ring-1 ring-primary"
                    : "border-border bg-card hover:border-primary/40 hover:bg-muted/20"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div
                    className={`rounded-lg p-2 ${
                      isSelected
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted text-foreground"
                    }`}
                  >
                    {option.icon}
                  </div>

                  {isSelected ? (
                    <CheckCircle2 className="h-4 w-4 text-primary shrink-0 mt-1" />
                  ) : (
                    <span className="text-[11px] font-mono text-muted-foreground mt-1">
                      :{option.defaultPort}
                    </span>
                  )}
                </div>

                <div className="mt-3 space-y-1">
                  <p className="font-semibold text-sm text-foreground">
                    {option.name}
                  </p>
                  <p className="text-xs text-muted-foreground leading-snug">
                    {option.tagline}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Step 2: Repository & Configuration */}
      {selectedStack && activeStackOption ? (
        <Card className="p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b pb-4">
            <div>
              <h2 className="text-base font-semibold">
                2. Connect Public {activeStackOption.name} Repository
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Expected signature:{" "}
                <span className="font-mono text-foreground">
                  {activeStackOption.detectedBy}
                </span>
              </p>
            </div>
          </div>

          <form
            onSubmit={form.handleSubmit(onSubmit)}
            className="space-y-4"
            noValidate
          >
            {/* Public GitHub Repo URL */}
            <Controller
              control={form.control}
              name="repoUrl"
              render={({ field, fieldState }) => (
                <TextField
                  isInvalid={fieldState.invalid}
                  isRequired
                  name={field.name}
                  type="url"
                  value={field.value}
                  onBlur={field.onBlur}
                  onChange={(val) => {
                    field.onChange(val);
                    setValidationError(null);
                    if (!nameManuallyEdited) {
                      const suggested = extractRepoNameFromGithubUrl(val);
                      if (suggested) {
                        form.setValue("name", suggested, {
                          shouldValidate: true,
                        });
                      }
                    }
                  }}
                >
                  <Label htmlFor="project-repo">
                    Public GitHub Repository URL
                  </Label>
                  <Input
                    ref={field.ref}
                    id="project-repo"
                    variant="secondary"
                    placeholder="https://github.com/username/public-repo"
                  />
                  {fieldState.error?.message ? (
                    <FieldError>{fieldState.error.message}</FieldError>
                  ) : (
                    <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1.5">
                      <GitBranch className="h-3.5 w-3.5 shrink-0" />
                      Paste a public GitHub repository URL — private repos are
                      not supported in this portfolio demo.
                    </p>
                  )}
                </TextField>
              )}
            />

            {/* Project Name & App Port */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <Controller
                  control={form.control}
                  name="name"
                  render={({ field, fieldState }) => (
                    <TextField
                      isInvalid={fieldState.invalid}
                      isRequired
                      name={field.name}
                      value={field.value}
                      onBlur={field.onBlur}
                      onChange={(val) => {
                        setNameManuallyEdited(val.trim().length > 0);
                        field.onChange(val);
                      }}
                    >
                      <Label htmlFor="project-name">Project Name</Label>
                      <Input
                        ref={field.ref}
                        id="project-name"
                        variant="secondary"
                        placeholder="my-portfolio-app"
                      />
                      {fieldState.error?.message && (
                        <FieldError>{fieldState.error.message}</FieldError>
                      )}
                    </TextField>
                  )}
                />
              </div>

              <div>
                <Controller
                  control={form.control}
                  name="internalPort"
                  render={({ field, fieldState }) => (
                    <TextField
                      isInvalid={fieldState.invalid}
                      isRequired
                      name={field.name}
                      type="number"
                      value={
                        field.value === undefined || Number.isNaN(field.value)
                          ? ""
                          : String(field.value)
                      }
                      onBlur={field.onBlur}
                      onChange={(val) => {
                        setPortManuallyEdited(true);
                        const parsed = val === "" ? Number.NaN : Number(val);
                        field.onChange(parsed);
                      }}
                    >
                      <Label htmlFor="project-port">App Port</Label>
                      <Input
                        variant="secondary"
                        ref={field.ref}
                        id="project-port"
                        placeholder={String(activeStackOption.defaultPort)}
                      />
                      {fieldState.error?.message && (
                        <FieldError>{fieldState.error.message}</FieldError>
                      )}
                    </TextField>
                  )}
                />
              </div>
            </div>

            {/* Stack Mismatch / Repo Error Banner */}
            {validationError && (
              <div className="rounded-lg border border-danger/30 bg-danger/10 px-4 py-3 flex items-start gap-2.5 text-xs text-danger">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="font-semibold">Repository Verification Failed</p>
                  <p className="leading-relaxed">{validationError}</p>
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-2">
              <Button
                type="button"
                variant="secondary"
                onPress={() => router.push("/dashboard/projects")}
                isDisabled={isPending}
              >
                Cancel
              </Button>
              <Button type="submit" isDisabled={isPending}>
                {isPending ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Rocket className="mr-2 h-4 w-4" />
                )}
                {isPending
                  ? "Verifying Repo & Deploying..."
                  : `Verify & Deploy ${activeStackOption.name}`}
              </Button>
            </div>
          </form>
        </Card>
      ) : (
        <Card className="p-8 text-center border-dashed text-sm text-muted-foreground">
          Select one of the supported stacks above to configure your GitHub
          repository.
        </Card>
      )}
    </div>
  );
}
