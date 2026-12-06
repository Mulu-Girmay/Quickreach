import { apiRequest } from "../../lib/api/client";
import type { AuthUser } from "../../app/authStore";

export interface TokenPair {
  token: string;
  refreshToken: string;
}

export interface AuthResponse extends TokenPair {
  user: AuthUser;
  message?: string;
}

export const authApi = {
  login(credentials: { email: string; password: string }) {
    return apiRequest<AuthResponse>({
      method: "POST",
      url: "/api/auth/login",
      data: credentials,
      skipAuth: true,
    });
  },
  register(input: {
    name: string;
    email: string;
    password: string;
    account_type: "citizen" | "volunteer";
    phone?: string;
    skills?: string[];
    credentials?: string[];
  }) {
    return apiRequest<AuthResponse>({
      method: "POST",
      url: "/api/auth/register",
      data: input,
      skipAuth: true,
    });
  },
  verifyEmail(token: string) {
    return apiRequest<{ success: boolean; email_verified: boolean }>({
      method: "POST",
      url: "/api/auth/verify-email",
      data: { token },
      skipAuth: true,
    });
  },
  resendVerification(email: string) {
    return apiRequest<{ message: string }>({
      method: "POST",
      url: "/api/auth/resend-verification",
      data: { email },
      skipAuth: true,
    });
  },
  forgotPassword(email: string) {
    return apiRequest<{ message: string }>({
      method: "POST",
      url: "/api/auth/forgot-password",
      data: { email },
      skipAuth: true,
    });
  },
  resetPassword(token: string, password: string) {
    return apiRequest<{ success: boolean; message: string }>({
      method: "POST",
      url: "/api/auth/reset-password",
      data: { token, password },
      skipAuth: true,
    });
  },
  activateInvitation(token: string, password: string) {
    return apiRequest<{ success: boolean; user: AuthUser }>({
      method: "POST",
      url: "/api/auth/activate",
      data: { token, password },
      skipAuth: true,
    });
  },
};
