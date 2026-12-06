import React, {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { apiFetch } from "../lib/api";
import { useAuthStore } from "../app/authStore";

const AuthContext = createContext(null);

const AUTH_USER_KEY = "quickreach_auth_user";
const LEGACY_TOKEN_KEYS = ["quickreach_auth_token", "quickreach_refresh_token"];

function normalizeRole(user) {
  const role = user?.role || "volunteer";
  return String(role).toLowerCase();
}

export function AuthProvider({ children }) {
  const user = useAuthStore((state) => state.user);
  const setSession = useAuthStore((state) => state.setSession);
  const [loading, setLoading] = useState(true);
  const [profileLoading, setProfileLoading] = useState(false);

  const persistUser = useCallback((nextUser) => {
    setSession(nextUser || null);
    for (const key of LEGACY_TOKEN_KEYS) {
      localStorage.removeItem(key);
    }
    if (nextUser) localStorage.setItem(AUTH_USER_KEY, JSON.stringify(nextUser));
    else localStorage.removeItem(AUTH_USER_KEY);
  }, [setSession]);

  const refreshUser = useCallback(async () => {
    try {
      setProfileLoading(true);
      const payload = await apiFetch("/api/auth/me");
      const freshUser = payload.user || payload.volunteer || null;
      if (freshUser) {
        persistUser(freshUser);
      }
      return freshUser;
    } catch (err) {
      const status = err?.status ?? err?.response?.status;
      const message = String(err?.message || "").toLowerCase();
      if (
        status === 400 ||
        status === 401 ||
        message.includes("401") ||
        message.includes("invalid token") ||
        message.includes("no authorization") ||
        message.includes("authentication required")
      ) {
        persistUser(null);
      }
      return null;
    } finally {
      setProfileLoading(false);
    }
  }, [persistUser]);

  useEffect(() => {
    for (const key of LEGACY_TOKEN_KEYS) {
      localStorage.removeItem(key);
    }
    const savedUser = localStorage.getItem(AUTH_USER_KEY);

    let parsedUser = null;
    if (savedUser) {
      try {
        parsedUser = JSON.parse(savedUser);
      } catch {
        localStorage.removeItem(AUTH_USER_KEY);
      }
    }

    setSession(parsedUser);
    setLoading(false);

    if (parsedUser) {
      void refreshUser();
    }
  }, [refreshUser, setSession]);

  const signIn = useCallback(async (email, password) => {
    const payload = await apiFetch("/api/auth/login", {
      method: "POST",
      auth: false,
      body: { email, password },
    });

    const authenticatedUser = payload.user || payload.volunteer || null;
    persistUser(authenticatedUser);
    return { data: payload, error: null };
  }, [persistUser]);

  const signUp = useCallback(async ({ email, password, name, skills, credentials, phone, account_type, agency_id }) => {
    const payload = await apiFetch("/api/auth/register", {
      method: "POST",
      auth: false,
      body: { email, password, name, skills, credentials, phone, account_type, agency_id },
    });

    const authenticatedUser = payload.user || payload.volunteer || null;
    persistUser(authenticatedUser);
    return { data: payload, error: null };
  }, [persistUser]);

  const signOut = useCallback(async () => {
    await apiFetch("/api/auth/logout", {
      method: "POST",
      auth: false,
    }).catch(() => {});
    persistUser(null);
    return { error: null };
  }, [persistUser]);

  const value = useMemo(() => {
    return {
      loading,
      profileLoading,
      user,
      session: user ? { user } : null,
      role: normalizeRole(user),
      signIn,
      signUp,
      signOut,
      refreshUser,
    };
  }, [loading, profileLoading, refreshUser, signIn, signOut, signUp, user]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}
