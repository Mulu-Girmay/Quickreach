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
const ACCESS_TOKEN_KEY = "quickreach_auth_token";
const REFRESH_TOKEN_KEY = "quickreach_refresh_token";

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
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
  headers: { "Content-Type": "application/json" },
});

let refreshRequest: Promise<string> | null = null;

function getStoredToken(key: string) {
  return typeof window === "undefined" ? null : window.localStorage.getItem(key);
}

function storeTokens(accessToken: string, refreshToken: string) {
  window.localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
  window.localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
  useAuthStore.getState().setTokens(accessToken, refreshToken);
}

function clearStoredSession() {
  window.localStorage.removeItem(ACCESS_TOKEN_KEY);
  window.localStorage.removeItem(REFRESH_TOKEN_KEY);
  window.localStorage.removeItem("quickreach_auth_user");
  useAuthStore.getState().clearSession();
}

apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  if (typeof FormData !== "undefined" && config.data instanceof FormData) {
    config.headers.setContentType(false);
  }
  if (config.skipAuth) return config;
  const token = getStoredToken(ACCESS_TOKEN_KEY);
  if (!token) {
    return Promise.reject(new Error("Authentication required."));
  }
  config.headers.Authorization = `Bearer ${token}`;
  return config;
});

async function refreshAccessToken() {
  const refreshToken = getStoredToken(REFRESH_TOKEN_KEY);
  if (!refreshToken) {
    clearStoredSession();
    throw new Error(i18n.t("errors.sessionExpired"));
  }

  const response = await refreshClient.post<{
    token?: string;
    refreshToken?: string;
  }>("/api/auth/refresh", { refreshToken });
  const accessToken = response.data.token;
  const nextRefreshToken = response.data.refreshToken;
  if (!accessToken || !nextRefreshToken) {
    clearStoredSession();
    throw new Error(i18n.t("errors.refreshIncomplete"));
  }
  storeTokens(accessToken, nextRefreshToken);
  return accessToken;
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
        const token = await refreshRequest;
        request.headers.Authorization = `Bearer ${token}`;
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
