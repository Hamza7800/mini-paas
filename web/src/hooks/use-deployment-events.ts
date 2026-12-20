"use client";

import { useEffect, useState } from "react";
import { fetchEventSource } from "@microsoft/fetch-event-source";
import { useQueryClient } from "@tanstack/react-query";
import api, { clearCachedToken, getValidJwt } from "@/lib/api-helper";
import { authClient } from "@/server/better-auth/auth-client";

const TERMINAL_STATUSES = new Set([
  "RUNNING",
  "ACTIVE",
  "FAILED",
  "CANCELED",
  "CANCELLED",
  "STOPPED",
  "CRASHED",
  "EXITED",
]);

interface DeploymentSsePayload {
  type?: string;
  deployment_id?: string;
  status?: string;
  message?: string;
  line?: string;
}

export function useDeploymentEvents(
  deploymentId: string | null | undefined,
  enabled = true
) {
  const { isPending } = authClient.useSession();
  const queryClient = useQueryClient();
  const [liveStatus, setLiveStatus] = useState<string | null>(null);
  const [liveMessage, setLiveMessage] = useState<string | null>(null);
  const [streamedBuildLines, setStreamedBuildLines] = useState<string[]>([]);
  const [streamOpen, setStreamOpen] = useState(false);

  const shouldConnect = Boolean(enabled && !isPending && deploymentId);

  useEffect(() => {
    if (!shouldConnect || !deploymentId) {
      return;
    }

    const baseUrl = (
      process.env.NEXT_PUBLIC_API_BASE_URL ||
      api.defaults.baseURL ||
      ""
    ).replace(/\/$/, "");

    if (!baseUrl) return;

    const controller = new AbortController();
    let fatalError = false;

    async function connect() {
      while (!controller.signal.aborted && !fatalError) {
        try {
          const token = await getValidJwt();
          if (!token) {
            throw new Error("Unable to retrieve authentication token");
          }

          let shouldReconnectWithFreshToken = false;

          await fetchEventSource(
            `${baseUrl}/deployments/${deploymentId}/events`,
            {
              method: "GET",
              headers: {
                Authorization: `Bearer ${token}`,
                Accept: "text/event-stream",
              },
              signal: controller.signal,
              openWhenHidden: true,

              async onopen(response) {
                const contentType = response.headers.get("content-type") ?? "";

                if (response.ok && contentType.includes("text/event-stream")) {
                  setStreamOpen(true);
                  return;
                }

                if (response.status === 401) {
                  clearCachedToken();
                  shouldReconnectWithFreshToken = true;
                  throw new Error("Token expired; refreshing token for SSE");
                }

                fatalError = [403, 404].includes(response.status);
                const body = await response.text();
                throw new Error(
                  `SSE connection failed: ${response.status} ${body}`
                );
              },

              onmessage(message) {
                if (message.event !== "deployment" || !message.data) return;

                const eventData = JSON.parse(
                  message.data
                ) as DeploymentSsePayload;

                // Live build log line: append directly without spamming query invalidation
                if (eventData.type === "build_log") {
                  const line = eventData.line;
                  if (line) {
                    setStreamedBuildLines((prev) => {
                      const next = [...prev, line];
                      return next.length > 2500 ? next.slice(-2500) : next;
                    });
                  }
                  return;
                }

                if (eventData.status) {
                  setLiveStatus(eventData.status.toLowerCase());
                }
                if (eventData.message) {
                  setLiveMessage(eventData.message);
                }

                // Refresh caches on lifecycle transitions
                void queryClient.invalidateQueries({
                  queryKey: ["deployment-details", deploymentId],
                });
                void queryClient.invalidateQueries({
                  queryKey: ["deployment-logs", deploymentId, "build"],
                });
                void queryClient.invalidateQueries({
                  queryKey: ["project-deployments"],
                });
                void queryClient.invalidateQueries({
                  queryKey: ["project-detail"],
                });
                void queryClient.invalidateQueries({
                  queryKey: ["user-projects"],
                });

                const normalized = eventData.status?.toUpperCase() ?? "";
                if (TERMINAL_STATUSES.has(normalized)) {
                  setStreamOpen(false);
                  controller.abort();
                }
              },

              onclose() {
                setStreamOpen(false);
              },

              onerror(error) {
                setStreamOpen(false);
                if (fatalError || shouldReconnectWithFreshToken) {
                  throw error;
                }
              },
            }
          );

          if (!shouldReconnectWithFreshToken) {
            break;
          }
        } catch {
          if (fatalError || controller.signal.aborted) {
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 2000));
        }
      }
    }

    void connect();

    return () => {
      controller.abort();
      setStreamOpen(false);
    };
  }, [deploymentId, queryClient, shouldConnect]);

  return {
    liveStatus,
    liveMessage,
    streamedBuildLines,
    isConnected: shouldConnect && streamOpen,
  };
}
