"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useRouter } from "nextjs-toploader/app";
import {
  Alert,
  AlertDialog,
  Button,
  Card,
  Chip,
  Drawer,
  FieldError,
  Input,
  Label,
  Switch,
  Tabs,
  TextArea,
  TextField,
  toast,
} from "@heroui/react";
import {
  ArrowLeft,
  Check,
  Copy,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Rocket,
  Search,
  ShieldCheck,
  Trash2,
  XCircle,
} from "lucide-react";
import {
  useBulkUpsertEnvVars,
  useCreateEnvVar,
  useDeleteEnvVar,
  useNewDeployment,
  useProjectDetail,
  useProjectEnvVars,
  useRevealEnvVar,
  useUpdateEnvVar,
} from "@/hooks/use-project";
import {
  EnvVarInput,
  EnvVarItem,
  formatStackLabel,
  isDeploymentInProgress,
} from "@/lib/types";

const ENV_KEY_REGEX = /^[A-Za-z_][A-Za-z0-9_]*$/;

function parseDotEnvText(raw: string): {
  items: EnvVarInput[];
  errors: string[];
} {
  const items: EnvVarInput[] = [];
  const errors: string[] = [];

  raw.split(/\r?\n/).forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) return;

    const normalized = trimmed.startsWith("export ")
      ? trimmed.slice(7).trim()
      : trimmed;
    const eqIdx = normalized.indexOf("=");
    if (eqIdx <= 0) {
      errors.push(`Line ${idx + 1}: missing '=' separator`);
      return;
    }

    const key = normalized.slice(0, eqIdx).trim();
    let value = normalized.slice(eqIdx + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (!ENV_KEY_REGEX.test(key)) {
      errors.push(`Line ${idx + 1}: invalid variable name '${key}'`);
      return;
    }
    if (key.toUpperCase() === "HOSTNAME") {
      errors.push(`Line ${idx + 1}: 'HOSTNAME' is reserved`);
      return;
    }

    items.push({ key, value, isSecret: true });
  });

  return { items, errors };
}

function formatDate(date: Date | string | null) {
  if (!date) return "—";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(date));
}

export default function ProjectEnvironmentPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();

  const { data: project, isLoading: isProjectLoading } = useProjectDetail(id);
  const {
    data: envData,
    isLoading: isEnvLoading,
    error: envError,
  } = useProjectEnvVars(id);

  const createEnv = useCreateEnvVar(id);
  const bulkEnv = useBulkUpsertEnvVars(id);
  const updateEnv = useUpdateEnvVar(id);
  const deleteEnv = useDeleteEnvVar(id);
  const revealEnv = useRevealEnvVar(id);
  const newDep = useNewDeployment();

  const [searchQuery, setSearchQuery] = useState("");
  const [revealedMap, setRevealedMap] = useState<Record<string, string>>({});
  const [revealingId, setRevealingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Right-side HeroUI Drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerMode, setDrawerMode] = useState<"single" | "bulk">("single");
  const [editingItem, setEditingItem] = useState<EnvVarItem | null>(null);

  // Single-variable form state
  const [varKey, setVarKey] = useState("");
  const [varValue, setVarValue] = useState("");
  const [varIsSecret, setVarIsSecret] = useState(true);
  const [showDrawerValue, setShowDrawerValue] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Bulk .env paste state
  const [bulkText, setBulkText] = useState("");

  // Delete confirmation dialog state
  const [deleteTarget, setDeleteTarget] = useState<EnvVarItem | null>(null);

  const envItems = useMemo(() => envData?.items ?? [], [envData?.items]);
  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return envItems;
    return envItems.filter((item) => item.key.toLowerCase().includes(q));
  }, [envItems, searchQuery]);

  const parsedBulk = useMemo(() => parseDotEnvText(bulkText), [bulkText]);

  const inProgressBuild = isDeploymentInProgress(
    project?.latestStatus ?? project?.status
  );

  const triggerRedeploy = () => {
    if (newDep.isPending || inProgressBuild) return;
    newDep.mutate(
      { projectId: id },
      {
        onSuccess: (created) => {
          router.push(`/dashboard/projects/deployments/${created.id}`);
        },
      }
    );
  };

  const notifyEnvChangedWithRedeployToast = (
    headline: string,
    shouldPromptRedeploy: boolean
  ) => {
    if (shouldPromptRedeploy && !inProgressBuild) {
      toast.warning(headline, {
        description:
          "Redeploy your project to inject the updated environment variables into your container.",
        timeout: 10000,
        actionProps: {
          children: "Redeploy Now",
          size: "sm",
          variant: "primary",
          onPress: () => {
            triggerRedeploy();
          },
        },
      });
    } else {
      toast.success(headline);
    }
  };

  const openCreateDrawer = (initialMode: "single" | "bulk" = "single") => {
    setEditingItem(null);
    setDrawerMode(initialMode);
    setVarKey("");
    setVarValue("");
    setVarIsSecret(true);
    setShowDrawerValue(false);
    setBulkText("");
    setFormError(null);
    setDrawerOpen(true);
  };

  const openEditDrawer = async (item: EnvVarItem) => {
    setEditingItem(item);
    setDrawerMode("single");
    setVarKey(item.key);
    setVarIsSecret(item.isSecret);
    setShowDrawerValue(!item.isSecret);
    setFormError(null);

    const cached = revealedMap[item.id];
    if (cached !== undefined) {
      setVarValue(cached);
      setDrawerOpen(true);
      return;
    }

    if (!item.isSecret) {
      setVarValue(item.maskedValue);
      setDrawerOpen(true);
      return;
    }

    setVarValue("");
    setDrawerOpen(true);
    try {
      const revealed = await revealEnv.mutateAsync(item.id);
      setRevealedMap((prev) => ({ ...prev, [item.id]: revealed.value }));
      setVarValue(revealed.value);
    } catch {
      // Error toast already handled by hook
    }
  };

  const handleToggleReveal = async (item: EnvVarItem) => {
    if (revealedMap[item.id] !== undefined) {
      setRevealedMap((prev) => {
        const copy = { ...prev };
        delete copy[item.id];
        return copy;
      });
      return;
    }

    setRevealingId(item.id);
    try {
      const res = await revealEnv.mutateAsync(item.id);
      setRevealedMap((prev) => ({ ...prev, [item.id]: res.value }));
    } finally {
      setRevealingId(null);
    }
  };

  const handleCopyValue = async (item: EnvVarItem) => {
    let plain = revealedMap[item.id];
    if (plain === undefined) {
      if (!item.isSecret) {
        plain = item.maskedValue;
      } else {
        setRevealingId(item.id);
        try {
          const res = await revealEnv.mutateAsync(item.id);
          plain = res.value;
        } finally {
          setRevealingId(null);
        }
      }
    }
    if (plain !== undefined) {
      await navigator.clipboard.writeText(plain);
      setCopiedId(item.id);
      toast.success(`Copied ${item.key}`);
      setTimeout(() => setCopiedId(null), 1500);
    }
  };

  const handleSaveDrawer = () => {
    setFormError(null);

    if (!editingItem && drawerMode === "bulk") {
      if (parsedBulk.errors.length > 0) {
        setFormError(parsedBulk.errors[0]);
        return;
      }
      if (parsedBulk.items.length === 0) {
        setFormError("Paste at least one KEY=VALUE pair.");
        return;
      }
      bulkEnv.mutate(parsedBulk.items, {
        onSuccess: (res) => {
          setDrawerOpen(false);
          setRevealedMap({});
          notifyEnvChangedWithRedeployToast(
            `Imported ${parsedBulk.items.length} variable(s)`,
            res.data.hasDeployments
          );
        },
      });
      return;
    }

    const cleanedKey = varKey.trim();
    if (!cleanedKey) {
      setFormError("Variable name is required.");
      return;
    }
    if (!ENV_KEY_REGEX.test(cleanedKey)) {
      setFormError(
        "Use letters, numbers, and underscores only (must not start with a number)."
      );
      return;
    }
    if (cleanedKey.toUpperCase() === "HOSTNAME") {
      setFormError("'HOSTNAME' is reserved by the container runtime.");
      return;
    }

    if (editingItem) {
      updateEnv.mutate(
        {
          envId: editingItem.id,
          payload: {
            key: cleanedKey,
            value: varValue,
            isSecret: varIsSecret,
          },
        },
        {
          onSuccess: (res) => {
            setDrawerOpen(false);
            setRevealedMap((prev) => {
              const copy = { ...prev };
              delete copy[editingItem.id];
              return copy;
            });
            notifyEnvChangedWithRedeployToast(
              `Updated ${cleanedKey}`,
              res.data.hasDeployments
            );
          },
        }
      );
    } else {
      createEnv.mutate(
        {
          key: cleanedKey,
          value: varValue,
          isSecret: varIsSecret,
        },
        {
          onSuccess: (res) => {
            setDrawerOpen(false);
            setRevealedMap({});
            notifyEnvChangedWithRedeployToast(
              `Saved ${cleanedKey}`,
              res.data.hasDeployments
            );
          },
        }
      );
    }
  };

  const isDrawerSaving =
    createEnv.isPending || bulkEnv.isPending || updateEnv.isPending;

  if (isProjectLoading || isEnvLoading) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 text-muted-foreground">
        <Loader2 className="h-7 w-7 animate-spin text-primary" />
        <p className="text-sm">Loading encrypted environment...</p>
      </div>
    );
  }

  if (envError || !envData) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-12">
        <Card className="p-8 text-center space-y-4">
          <div className="mx-auto rounded-full bg-danger/10 p-3 w-fit text-danger">
            <XCircle className="h-6 w-6" />
          </div>
          <h2 className="text-lg font-semibold">
            Unable to load environment variables
          </h2>
          <p className="text-sm text-muted-foreground">
            {envError instanceof Error
              ? envError.message
              : "Could not retrieve environment configuration."}
          </p>
          <Link href={`/dashboard/projects/${id}`}>
            <Button variant="secondary">Back to Project</Button>
          </Link>
        </Card>
      </div>
    );
  }

  return (
    <div className="w-full max-w-4xl mx-auto px-4 py-8 space-y-6">
      <Link
        href="/dashboard/projects"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
      >
        <ArrowLeft className="h-4 w-4" />
        Projects
      </Link>

      {/* Project Title + Sub-Navigation */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-2xl font-bold tracking-tight">
                {project?.name ?? "Project"}
              </h1>
              {project?.stack && (
                <Chip size="sm" variant="secondary">
                  {formatStackLabel(project.stack)}
                </Chip>
              )}
              <Chip size="sm" variant="soft" color="accent">
                <span className="flex items-center gap-1">
                  <ShieldCheck className="h-3 w-3" />
                  AES-256-GCM
                </span>
              </Chip>
            </div>
            <p className="text-xs text-muted-foreground">
              Secrets are encrypted at rest and decrypted in memory only when
              booting your isolated container.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => openCreateDrawer("bulk")}
            >
              <FileText className="mr-1.5 h-3.5 w-3.5" />
              Import .env
            </Button>
            <Button size="sm" onClick={() => openCreateDrawer("single")}>
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              New Variable
            </Button>
          </div>
        </div>

        {/* Shared Project Sub-Nav */}
        <div className="flex items-center gap-2 border-b pb-3">
          <Link href={`/dashboard/projects/${id}`}>
            <Button size="sm" variant="secondary">
              <Layers className="mr-1.5 h-3.5 w-3.5" />
              Deployments
            </Button>
          </Link>
          <Link href={`/dashboard/projects/${id}/environment`}>
            <Button size="sm" variant="primary">
              <KeyRound className="mr-1.5 h-3.5 w-3.5" />
              Environment
              <Chip size="sm" variant="soft" className="ml-1.5">
                {envItems.length}
              </Chip>
            </Button>
          </Link>
        </div>
      </div>

      {/* Unapplied Env Changes Redeploy Banner */}
      {envData.needsRedeploy && !inProgressBuild && (
        <Alert status="warning" className="items-center">
          <Alert.Indicator />
          <Alert.Content className="flex-1">
            <Alert.Title className="font-semibold text-sm">
              Redeployment required to apply changes
            </Alert.Title>
            <Alert.Description className="text-xs">
              Environment variables were modified after your current deployment
              started. Redeploy to inject the updated values with zero downtime.
            </Alert.Description>
          </Alert.Content>
          <Button
            size="sm"
            isDisabled={newDep.isPending}
            onClick={triggerRedeploy}
          >
            {newDep.isPending ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Rocket className="mr-1.5 h-3.5 w-3.5" />
            )}
            Redeploy Now
          </Button>
        </Alert>
      )}

      {/* Search Bar */}
      {envItems.length > 0 && (
        <div className="relative max-w-xs">
          <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
          <TextField
            aria-label="Filter environment variables"
            value={searchQuery}
            onChange={setSearchQuery}
          >
            <Input
              variant="secondary"
              placeholder="Filter by key..."
              className="pl-9"
            />
          </TextField>
        </div>
      )}

      {/* Variables List or Empty State */}
      {envItems.length === 0 ? (
        <Card className="p-12 flex flex-col items-center justify-center text-center border-dashed">
          <div className="rounded-full bg-primary/10 p-3 mb-4 text-primary">
            <KeyRound className="h-6 w-6" />
          </div>
          <h2 className="text-base font-semibold">
            No environment variables configured
          </h2>
          <p className="text-xs text-muted-foreground max-w-sm mt-1 mb-5">
            Add API keys, database URLs, or configuration flags. All values are
            encrypted with AES-256-GCM before being stored in PostgreSQL.
          </p>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => openCreateDrawer("bulk")}
            >
              <FileText className="mr-1.5 h-3.5 w-3.5" />
              Paste .env File
            </Button>
            <Button size="sm" onClick={() => openCreateDrawer("single")}>
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              New Variable
            </Button>
          </div>
        </Card>
      ) : (
        <Card className="p-0 divide-y overflow-hidden">
          {filteredItems.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted-foreground">
              No variables matching &ldquo;{searchQuery}&rdquo;.
            </div>
          ) : (
            filteredItems.map((item) => {
              const revealedValue = revealedMap[item.id];
              const isRevealed =
                revealedValue !== undefined || !item.isSecret;
              const displayValue =
                revealedValue !== undefined
                  ? revealedValue
                  : item.maskedValue;

              return (
                <div
                  key={item.id}
                  className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-muted/15 transition-colors"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-sm font-semibold text-foreground">
                        {item.key}
                      </span>
                      {item.isSecret && (
                        <Chip size="sm" variant="soft" color="default">
                          <span className="flex items-center gap-1 text-[10px]">
                            <Lock className="h-2.5 w-2.5" />
                            Secret
                          </span>
                        </Chip>
                      )}
                      <span className="text-[11px] text-muted-foreground">
                        Updated {formatDate(item.updatedAt ?? item.createdAt)}
                      </span>
                    </div>

                    <p className="font-mono text-xs text-muted-foreground truncate max-w-xl">
                      {displayValue}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {item.isSecret && (
                      <Button
                        size="sm"
                        variant="secondary"
                        isDisabled={revealingId === item.id}
                        onClick={() => {
                          void handleToggleReveal(item);
                        }}
                      >
                        {revealingId === item.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : isRevealed ? (
                          <EyeOff className="h-3.5 w-3.5" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                      </Button>
                    )}

                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        void handleCopyValue(item);
                      }}
                    >
                      {copiedId === item.id ? (
                        <Check className="h-3.5 w-3.5 text-success" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </Button>

                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        void openEditDrawer(item);
                      }}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>

                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setDeleteTarget(item)}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-danger" />
                    </Button>
                  </div>
                </div>
              );
            })
          )}
        </Card>
      )}

      {/* Right-Side HeroUI Drawer for Adding / Importing / Editing Variables */}
      <Drawer isOpen={drawerOpen} onOpenChange={setDrawerOpen}>
        <Drawer.Backdrop>
          <Drawer.Content placement="right" className="w-full max-w-md">
            <Drawer.Dialog className="flex h-full flex-col">
              <Drawer.CloseTrigger />
              <Drawer.Header className="border-b pb-4">
                <Drawer.Heading className="text-lg font-semibold">
                  {editingItem
                    ? `Edit ${editingItem.key}`
                    : "Add Environment Variables"}
                </Drawer.Heading>
                <p className="text-xs text-muted-foreground mt-1">
                  Values are encrypted with AES-256-GCM before storage and never
                  printed in build logs.
                </p>
              </Drawer.Header>

              <Drawer.Body className="flex-1 overflow-y-auto py-5 space-y-5">
                {!editingItem && (
                  <Tabs
                    selectedKey={drawerMode}
                    onSelectionChange={(key) => {
                      setDrawerMode(key === "bulk" ? "bulk" : "single");
                      setFormError(null);
                    }}
                  >
                    <Tabs.ListContainer>
                      <Tabs.List aria-label="Variable input mode">
                        <Tabs.Tab id="single">
                          Single Variable
                          <Tabs.Indicator />
                        </Tabs.Tab>
                        <Tabs.Tab id="bulk">
                          Paste .env
                          <Tabs.Indicator />
                        </Tabs.Tab>
                      </Tabs.List>
                    </Tabs.ListContainer>
                  </Tabs>
                )}

                {!editingItem && drawerMode === "bulk" ? (
                  <div className="space-y-3">
                    <TextField
                      value={bulkText}
                      onChange={(val) => {
                        setBulkText(val);
                        setFormError(null);
                      }}
                    >
                      <Label htmlFor="bulk-env-input">.env Contents</Label>
                      <TextArea
                        id="bulk-env-input"
                        variant="secondary"
                        rows={10}
                        placeholder={
                          "DATABASE_URL=postgresql://user:pass@host:5432/db\nJWT_SECRET=super-secret-key\nNEXT_PUBLIC_APP_NAME=MiniPaaS"
                        }
                        className="font-mono text-xs"
                      />
                    </TextField>

                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span>
                        Detected{" "}
                        <strong className="text-foreground">
                          {parsedBulk.items.length}
                        </strong>{" "}
                        valid variable(s)
                      </span>
                      <span>Existing keys will be updated</span>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <TextField
                      isRequired
                      value={varKey}
                      onChange={(val) => {
                        setFormError(null);
                        // Smart .env line paste detection when adding a new single variable!
                        if (
                          !editingItem &&
                          val.includes("=") &&
                          val.includes("\n")
                        ) {
                          setBulkText(val);
                          setDrawerMode("bulk");
                          return;
                        }
                        if (!editingItem && val.includes("=") && !varValue) {
                          const eq = val.indexOf("=");
                          const k = val.slice(0, eq).trim();
                          const v = val
                            .slice(eq + 1)
                            .trim()
                            .replace(/^['"]|['"]$/g, "");
                          if (ENV_KEY_REGEX.test(k)) {
                            setVarKey(k);
                            setVarValue(v);
                            return;
                          }
                        }
                        setVarKey(val);
                      }}
                    >
                      <Label htmlFor="env-key-input">Name</Label>
                      <Input
                        id="env-key-input"
                        variant="secondary"
                        placeholder="DATABASE_URL"
                        className="font-mono"
                      />
                    </TextField>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <Label htmlFor="env-val-input">Value</Label>
                        {varIsSecret && (
                          <button
                            type="button"
                            onClick={() => setShowDrawerValue((s) => !s)}
                            className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
                          >
                            {showDrawerValue ? (
                              <>
                                <EyeOff className="h-3 w-3" /> Hide
                              </>
                            ) : (
                              <>
                                <Eye className="h-3 w-3" /> Show
                              </>
                            )}
                          </button>
                        )}
                      </div>

                      {revealEnv.isPending && editingItem ? (
                        <div className="flex items-center gap-2 text-xs text-muted-foreground py-2">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Decrypting current value...
                        </div>
                      ) : varIsSecret && !showDrawerValue ? (
                        <TextField value={varValue} onChange={setVarValue}>
                          <Input
                            id="env-val-input"
                            type="password"
                            variant="secondary"
                            placeholder="Enter secret value..."
                            className="font-mono"
                          />
                        </TextField>
                      ) : (
                        <TextField value={varValue} onChange={setVarValue}>
                          <TextArea
                            id="env-val-input"
                            variant="secondary"
                            rows={4}
                            placeholder="Enter variable value..."
                            className="font-mono text-xs"
                          />
                        </TextField>
                      )}
                    </div>

                    <div className="rounded-lg border bg-muted/20 p-3.5 flex items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <p className="text-xs font-medium text-foreground">
                          Mask value as secret
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Hides plaintext in the dashboard unless explicitly
                          revealed.
                        </p>
                      </div>
                      <Switch
                        isSelected={varIsSecret}
                        onChange={setVarIsSecret}
                        aria-label="Mask value as secret"
                      >
                        <Switch.Control>
                          <Switch.Thumb />
                        </Switch.Control>
                      </Switch>
                    </div>
                  </div>
                )}

                {formError && (
                  <FieldError className="block text-xs text-danger">
                    {formError}
                  </FieldError>
                )}
              </Drawer.Body>

              <Drawer.Footer className="border-t pt-4 flex items-center justify-end gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  isDisabled={isDrawerSaving}
                  onClick={() => setDrawerOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  isDisabled={
                    isDrawerSaving || (Boolean(editingItem) && revealEnv.isPending)
                  }
                  onClick={handleSaveDrawer}
                >
                  {isDrawerSaving && (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  )}
                  {editingItem ? "Save Changes" : "Encrypt & Save"}
                </Button>
              </Drawer.Footer>
            </Drawer.Dialog>
          </Drawer.Content>
        </Drawer.Backdrop>
      </Drawer>

      {/* HeroUI AlertDialog for Variable Deletion */}
      <AlertDialog
        isOpen={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialog.Backdrop isDismissable>
          <AlertDialog.Container>
            <AlertDialog.Dialog className="sm:max-w-md">
              <AlertDialog.CloseTrigger />
              <AlertDialog.Header>
                <AlertDialog.Icon status="danger" />
                <AlertDialog.Heading>
                  Delete {deleteTarget?.key}?
                </AlertDialog.Heading>
              </AlertDialog.Header>
              <AlertDialog.Body>
                <p className="text-sm text-muted-foreground">
                  This variable will be permanently removed from PostgreSQL and
                  omitted on future deployments of{" "}
                  <strong className="text-foreground">{project?.name}</strong>.
                </p>
              </AlertDialog.Body>
              <AlertDialog.Footer className="gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setDeleteTarget(null)}
                >
                  Cancel
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  isDisabled={deleteEnv.isPending}
                  onClick={() => {
                    if (!deleteTarget) return;
                    const keyName = deleteTarget.key;
                    deleteEnv.mutate(deleteTarget.id, {
                      onSuccess: (res) => {
                        setDeleteTarget(null);
                        notifyEnvChangedWithRedeployToast(
                          `Deleted ${keyName}`,
                          res.data.hasDeployments
                        );
                      },
                    });
                  }}
                >
                  {deleteEnv.isPending && (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  )}
                  Delete Variable
                </Button>
              </AlertDialog.Footer>
            </AlertDialog.Dialog>
          </AlertDialog.Container>
        </AlertDialog.Backdrop>
      </AlertDialog>
    </div>
  );
}
