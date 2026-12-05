import axios from "axios";

const api = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8010",
  timeout: 10000,
  headers: {
    "Content-Type": "application/json",
  },
});

api.interceptors.response.use(
  (response) => response.data,
  (error) => {
    if (error.response) {
      const { data, status } = error.response;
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
