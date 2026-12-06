import { create } from "zustand";

export interface AuthUser {
  id?: string;
  _id?: string;
  name?: string;
  email?: string;
  role?: string;
  agency_id?: string;
  [key: string]: unknown;
}

interface AuthState {
  user: AuthUser | null;
  accessToken: string | null;
  refreshToken: string | null;
  setSession: (
    accessToken: string | null,
    refreshToken: string | null,
    user: AuthUser | null,
  ) => void;
  setTokens: (accessToken: string, refreshToken: string) => void;
  clearSession: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  accessToken: null,
  refreshToken: null,
  setSession: (accessToken, refreshToken, user) =>
    set({ accessToken, refreshToken, user }),
  setTokens: (accessToken, refreshToken) =>
    set({ accessToken, refreshToken }),
  clearSession: () =>
    set({ user: null, accessToken: null, refreshToken: null }),
}));
