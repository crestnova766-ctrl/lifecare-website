import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import api, { UNAUTHORIZED_EVENT } from "../api/client";

export const ROLES = {
  ADMIN: "Admin",
  MANAGER: "ClinicManager",
  RECEPTION: "Receptionist",
  PROVIDER: "Provider",
};

// Role groups used by routes and navigation
export const ROLE_GROUPS = {
  admin: ["Admin"],
  audit: ["Admin", "ClinicManager"],
  management: ["ClinicManager", "Admin"],
  frontDesk: ["Receptionist", "ClinicManager", "Admin"],
  provider: ["Provider"],
  all: ["Admin", "ClinicManager", "Receptionist", "Provider"],
};

export const ROLE_HOME = {
  Admin: "/admin/users",
  ClinicManager: "/manager",
  Receptionist: "/reception",
  Provider: "/provider",
};

export function homePathFor(role) {
  return ROLE_HOME[role] || "/login";
}

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  // true after an explicit sign-out: RequireAuth then redirects to /login without a "from" location
  const [signedOut, setSignedOut] = useState(false);

  const refresh = useCallback(async () => {
    // Retry briefly when the API is restarting (proxy 5xx / network); a 401/403 means signed out.
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        const res = await api.get("/auth/me");
        const next = (res && res.data) || null;
        setUser(next);
        setLoading(false);
        return next;
      } catch (err) {
        const transient = !err || err.status === 0 || err.status >= 500;
        if (!transient || attempt === 3) break;
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    }
    setUser(null);
    setLoading(false);
    return null;
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Any non-auth 401 means the cookie expired: drop the user (RequireAuth redirects).
  useEffect(() => {
    const onUnauthorized = () => setUser(null);
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, []);

  const login = useCallback(async (email, password) => {
    const res = await api.post("/auth/login", { email, password });
    const next = (res && res.data) || null;
    setSignedOut(false);
    setUser(next);
    setLoading(false);
    return next;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post("/auth/logout");
    } catch (_) {
      /* cookie may already be gone */
    }
    setSignedOut(true);
    setUser(null);
  }, []);

  const hasRole = useCallback(
    (...roles) => {
      if (!user) return false;
      const list = roles.flat();
      return list.includes(user.role);
    },
    [user]
  );

  const value = useMemo(
    () => ({ user, loading, signedOut, login, logout, refresh, hasRole, setUser }),
    [user, loading, signedOut, login, logout, refresh, hasRole]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}

export default AuthContext;
