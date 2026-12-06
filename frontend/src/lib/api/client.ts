import axios, {
  AxiosError,
  type AxiosRequestConfig,
  type InternalAxiosRequestConfig,
} from "axios";
import { useAuthStore } from "../../app/authStore";
import i18n from "../i18n";

declare module "axios" {
  export interface AxiosRequestConfig {
    skipAuth?: boolean;
    _retry?: boolean;
  }
}

const API_BASE_URL = (
  import.meta.env.VITE_API_URL ||
  import.meta.env.VITE_API_BASE_URL ||
  ""
).replace(/\/$/, "");
const CSRF_COOKIE_NAME = "quickreach_csrf_token";
const LEGACY_ACCESS_TOKEN_KEY = "quickreach_auth_token";
const LEGACY_REFRESH_TOKEN_KEY = "quickreach_refresh_token";
const SAFE_HTTP_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  withCredentials: true,
  headers: { "Content-Type": "application/json" },
});

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly retryable = false,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const refreshClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 8000,
  withCredentials: true,
  headers: { "Content-Type": "application/json" },
});

let refreshRequest: Promise<void> | null = null;

function getCookie(name: string): string | null {
  if (typeof document === "undefined" || !document.cookie) return null;
  const prefix = `${name}=`;
  for (const part of document.cookie.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      try {
        return decodeURIComponent(trimmed.slice(prefix.length));
      } catch {
        return trimmed.slice(prefix.length);
      }
    }
  }
  return null;
}

function clearStoredSession() {
  if (typeof window !== "undefined") {
    window.localStorage.removeItem(LEGACY_ACCESS_TOKEN_KEY);
    window.localStorage.removeItem(LEGACY_REFRESH_TOKEN_KEY);
    window.localStorage.removeItem("quickreach_auth_user");
  }
  useAuthStore.getState().clearSession();
}

apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  if (typeof FormData !== "undefined" && config.data instanceof FormData) {
    config.headers.setContentType(false);
  }
  const method = String(config.method || "GET").toUpperCase();
  if (!SAFE_HTTP_METHODS.has(method)) {
    const csrfToken = getCookie(CSRF_COOKIE_NAME);
    if (csrfToken) {
      config.headers["X-CSRF-Token"] = csrfToken;
    }
  }
  return config;
});

async function refreshAccessToken(): Promise<void> {
  const csrfToken = getCookie(CSRF_COOKIE_NAME);
  await refreshClient.post(
    "/api/auth/refresh",
    undefined,
    csrfToken ? { headers: { "X-CSRF-Token": csrfToken } } : undefined,
  );
}

apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError<{ error?: string; message?: string }>) => {
    const request = error.config;
    if (
      error.response?.status === 401 &&
      request &&
      !request.skipAuth &&
      !request._retry
    ) {
      request._retry = true;
      try {
        refreshRequest ??= refreshAccessToken().finally(() => {
          refreshRequest = null;
        });
        await refreshRequest;
        return apiClient(request);
      } catch (refreshError) {
        if (
          axios.isAxiosError(refreshError) &&
          [400, 401].includes(refreshError.response?.status ?? 0)
        ) {
          clearStoredSession();
        }
        return Promise.reject(refreshError);
      }
    }

    const message =
      error.response?.data?.error ||
      error.response?.data?.message ||
      error.message ||
      i18n.t("errors.requestFailed");
    const status = error.response?.status;
    const retryable =
      !status || status >= 500 || status === 408 || status === 429;
    return Promise.reject(new ApiError(message, status, retryable));
  },
);

export async function apiRequest<T>(
  config: AxiosRequestConfig,
): Promise<T> {
  const response = await apiClient.request<T>(config);
  return response.data;
}
