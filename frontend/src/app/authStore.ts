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
  setSession: (user: AuthUser | null) => void;
  clearSession: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  setSession: (user) => set({ user }),
  clearSession: () => set({ user: null }),
}));
