import { authClient } from "@/server/better-auth/auth-client";
import axios from "axios";

const api = axios.create({
  baseURL:
    process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8010/api/v1/",
  timeout: 10000,
  headers: {
    "Content-Type": "application/json",
  },
});

let cachedToken: string | null = null;
let tokenExpiresAt = 0;

async function getValidJwt(): Promise<string | null> {
  const now = Date.now();

  if (cachedToken && now < tokenExpiresAt - 30_000) {
    return cachedToken;
  }
  const { data, error } = await authClient.token();

  if (error || !data?.token) {
    cachedToken = null;
    tokenExpiresAt = 0;
    return null;
  }

  cachedToken = data.token;
  try {
    const payloadBase64 = data.token.split(".")[1];
    const payload = JSON.parse(atob(payloadBase64));
    tokenExpiresAt = payload.exp ? payload.exp * 1000 : now + 10 * 60_000;
  } catch {
    tokenExpiresAt = now + 10 * 60_000;
  }

  return cachedToken;
}

api.interceptors.request.use(
  async (config) => {
    if (typeof window !== "undefined") {
      const token = await getValidJwt();
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }
    }
    return config;
  },
  (error) => Promise.reject(error)
);

api.interceptors.response.use(
  (response) => response.data,
  (error) => {
    if (error.response) {
      const { data, status } = error.response;

      if (status === 401) {
        cachedToken = null;
        tokenExpiresAt = 0;
      }

      return Promise.reject(
        new Error(data?.detail || data?.message || `Server error (${status})`)
      );
    }

    if (error.request) {
      return Promise.reject(
        new Error(`Cannot reach API at ${api.defaults.baseURL}`)
      );
    }

    return Promise.reject(new Error(error.message || "Request failed."));
  }
);

export default api;
