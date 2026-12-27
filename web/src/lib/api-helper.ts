import axios from "axios";
import {authClient} from "@/server/better-auth/auth-client";

const api = axios.create({
    baseURL: process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000/api/v1",
    timeout: 25000,
    headers: {
        "Content-Type": "application/json",
    },
});

let cachedToken: string | null = null;
let tokenExpiresAt = 0;
let inFlightTokenPromise: Promise<string | null> | null = null;

export function clearCachedToken() {
    cachedToken = null;
    tokenExpiresAt = 0;
    inFlightTokenPromise = null;
}

async function fetchFreshJwt(): Promise<string | null> {
    try {
        const {data, error} = await authClient.token();
        if (error || !data?.token) {
            clearCachedToken();
            return null;
        }

        cachedToken = data.token;
        try {
            const payloadBase64 = data.token.split(".")[1];
            const payload = JSON.parse(atob(payloadBase64));
            tokenExpiresAt = payload.exp ? payload.exp * 1000 : Date.now() + 10 * 60_000;
        } catch {
            tokenExpiresAt = Date.now() + 10 * 60_000;
        }

        return cachedToken;
    } catch {
        clearCachedToken();
        return null;
    } finally {
        inFlightTokenPromise = null;
    }
}

export async function getValidJwt(): Promise<string | null> {
    // 1. Return immediately if we already have a valid cached token (>30s left)
    if (cachedToken && Date.now() < tokenExpiresAt - 30_000) {
        return cachedToken;
    }

    // 2. If another request is ALREADY fetching a token, wait for that same promise!
    if (!inFlightTokenPromise) {
        inFlightTokenPromise = fetchFreshJwt();
    }

    return inFlightTokenPromise;
}

// Request Interceptor: Pauses request until token is ready
api.interceptors.request.use(
    async (config) => {
        if (typeof window !== "undefined") {
            const token = await getValidJwt();

            // Block request immediately if user has no valid session/token
            if (!token) {
                return Promise.reject(new Error("Please log in to continue."));
            }

            config.headers.Authorization = `Bearer ${token}`;
        }
        return config;
    },
    (error) => Promise.reject(error)
);

// Response Interceptor: Extracts clean `{ message }` from FastAPI
api.interceptors.response.use(
    (response) => response.data,
    (error) => {
        if (error.response) {
            const {data, status} = error.response;

            if (status === 401) {
                clearCachedToken();
            }

            return Promise.reject(
                new Error(data?.message || data?.detail || `Server error (${status})`)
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
