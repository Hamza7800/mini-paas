import axios from "axios";

const api = axios.create({
  baseURL: process.env.API_BASE_URL,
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

      return Promise.reject({
        status,
        message: data?.message || "An unexpected server error occurred.",
        errors: data?.errors || null,
      });
    }
    if (error.request) {
      return Promise.reject({
        status: 0,
        message: "Network error. Please check your internet connection.",
      });
    }
    return Promise.reject({
      status: -1,
      message: error.message || "Request failed.",
    });
  }
);

export default api;
