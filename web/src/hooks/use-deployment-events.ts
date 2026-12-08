"use client";

import { useEffect } from "react";
import { fetchEventSource } from "@microsoft/fetch-event-source";
import { useQueryClient } from "@tanstack/react-query";
import { authClient } from "@/server/better-auth/auth-client";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL;

export function useDeploymentEvents(deploymentId: string) {
  const { isPending } = authClient.useSession();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (isPending) return;
    if (!deploymentId || !API_BASE_URL) return;
    console.log("Inside SSE useEffect");
    const controller = new AbortController();
    let fatalError = false;

    async function connect() {
      try {
        // Get a JWT from Better Auth
        const { data, error } = await authClient.token();

        if (error || !data?.token) {
          throw new Error("Unable to retrieve authentication token");
        }

        await fetchEventSource(
          `${API_BASE_URL?.replace(
            /\/$/,
            ""
          )}/deployments/${deploymentId}/events`,
          {
            method: "GET",

            headers: {
              Authorization: `Bearer ${data.token}`,
              Accept: "text/event-stream",
            },

            signal: controller.signal,
            openWhenHidden: true,

            async onopen(response) {
              const contentType = response.headers.get("content-type") ?? "";

              if (response.ok && contentType.includes("text/event-stream")) {
                console.log("SSE connected:", deploymentId);
                return;
              }

              fatalError = [401, 403, 404].includes(response.status);

              const body = await response.text();

              throw new Error(
                `SSE connection failed: ${response.status} ${body}`
              );
            },

            onmessage(message) {
              if (message.event !== "deployment") return;
              const eventData = JSON.parse(message.data);
              console.log("Deployment event:", message.data);

              const terminalStatuses = ["RUNNING", "FAILED", "CANCELLED"];

              void queryClient.invalidateQueries({
                queryKey: ["deployment-details", deploymentId],
              });

              if (terminalStatuses.includes(eventData.status?.toUpperCase())) {
                console.log("Deployment finished. Closing SSE connection.");
                void queryClient.invalidateQueries({
                  queryKey: ["project-deployments"],
                });
                void queryClient.invalidateQueries({
                  queryKey: ["user-projects"],
                });

                controller.abort();
              }
            },

            onerror(error) {
              console.error("SSE connection error:", error);

              // Fatal HTTP errors should not retry endlessly.
              // Other connection errors can be retried by the library.
              if (fatalError) {
                throw error;
              }
            },
          }
        );
      } catch (error) {
        if (!controller.signal.aborted) {
          console.error("Could not establish SSE connection:", error);
        }
      }
    }

    void connect();

    return () => {
      controller.abort();
    };
  }, [deploymentId, queryClient, isPending]);
}
