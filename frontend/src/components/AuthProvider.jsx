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

const AUTH_TOKEN_KEY = "quickreach_auth_token";
const REFRESH_TOKEN_KEY = "quickreach_refresh_token";
const AUTH_USER_KEY = "quickreach_auth_user";

function normalizeRole(user) {
  const role = user?.role || "volunteer";
  return String(role).toLowerCase();
}

export function AuthProvider({ children }) {
  const user = useAuthStore((state) => state.user);
  const token = useAuthStore((state) => state.accessToken);
  const setSession = useAuthStore((state) => state.setSession);
  const [loading, setLoading] = useState(true);
  const [profileLoading, setProfileLoading] = useState(false);

  const persistAuth = useCallback((nextToken, nextRefreshToken, nextUser) => {
    setSession(nextToken || null, nextRefreshToken || null, nextUser || null);
    if (nextToken) localStorage.setItem(AUTH_TOKEN_KEY, nextToken);
    else localStorage.removeItem(AUTH_TOKEN_KEY);
    if (nextRefreshToken) {
      localStorage.setItem(REFRESH_TOKEN_KEY, nextRefreshToken);
    } else {
      localStorage.removeItem(REFRESH_TOKEN_KEY);
    }
    if (nextUser) localStorage.setItem(AUTH_USER_KEY, JSON.stringify(nextUser));
    else localStorage.removeItem(AUTH_USER_KEY);
  }, [setSession]);

  const refreshUser = useCallback(async () => {
    const currentToken = localStorage.getItem(AUTH_TOKEN_KEY);
    if (!currentToken) {
      setProfileLoading(false);
      return null;
    }
    try {
      setProfileLoading(true);
      const payload = await apiFetch("/api/auth/me");
      const freshUser = payload.user || payload.volunteer || null;
      if (freshUser) {
        setSession(currentToken, localStorage.getItem(REFRESH_TOKEN_KEY), freshUser);
        localStorage.setItem(AUTH_USER_KEY, JSON.stringify(freshUser));
      }
      return freshUser;
    } catch (err) {
      // If unauthorized/expired token, clear session
      const message = String(err.message || "").toLowerCase();
      if (
        message.includes("401") ||
        message.includes("invalid token") ||
        message.includes("authentication required")
      ) {
        persistAuth(null, null, null);
      }
      // For network blips or offline, keep cached user
      return null;
    } finally {
      setProfileLoading(false);
    }
  }, [persistAuth, setSession]);

  useEffect(() => {
    const savedToken = localStorage.getItem(AUTH_TOKEN_KEY);
    const savedRefreshToken = localStorage.getItem(REFRESH_TOKEN_KEY);
    const savedUser = localStorage.getItem(AUTH_USER_KEY);

    let parsedUser = null;
    if (savedUser) {
      try {
        parsedUser = JSON.parse(savedUser);
      } catch {
        localStorage.removeItem(AUTH_USER_KEY);
      }
    }

    setSession(savedToken || null, savedRefreshToken || null, parsedUser);
    setLoading(false);

    // If token exists, refresh profile in background once to verify validity and keep fresh
    if (savedToken) {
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
    persistAuth(payload.token, payload.refreshToken, authenticatedUser);
    return { data: payload, error: null };
  }, [persistAuth]);

  const signUp = useCallback(async ({ email, password, name, skills, credentials, phone, account_type, agency_id }) => {
    const payload = await apiFetch("/api/auth/register", {
      method: "POST",
      auth: false,
      body: { email, password, name, skills, credentials, phone, account_type, agency_id },
    });

    const authenticatedUser = payload.user || payload.volunteer || null;
    persistAuth(payload.token, payload.refreshToken, authenticatedUser);
    return { data: payload, error: null };
  }, [persistAuth]);

  const signOut = useCallback(async () => {
    persistAuth(null, null, null);
    return { error: null };
  }, [persistAuth]);

  const value = useMemo(() => {
    return {
      loading,
      profileLoading,
      user,
      session: token ? { access_token: token, user } : null,
      role: normalizeRole(user),
      signIn,
      signUp,
      signOut,
      refreshUser,
    };
  }, [loading, profileLoading, refreshUser, signIn, signOut, signUp, token, user]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}
