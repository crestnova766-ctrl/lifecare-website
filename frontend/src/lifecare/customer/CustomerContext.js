// Patient portal session state: portal config and the signed-in customer account.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import customerApi from "./customerApi";

const CustomerContext = createContext(null);

export const STEP_PATHS = { verify_email: "/portal/verify", complete_profile: "/portal/setup", done: "/portal/home" };

export function CustomerProvider({ children }) {
  const [config, setConfig] = useState(null);
  const [account, setAccount] = useState(null);
  const [loading, setLoading] = useState(true);
  const [devCode, setDevCode] = useState(null);

  const refresh = useCallback(async () => {
    try {
      setAccount(await customerApi.me());
    } catch (_) {
      setAccount(null);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const cfg = await customerApi.config();
        if (!alive) return;
        setConfig(cfg);
        if (cfg.enabled) await refresh();
      } catch (_) {
        if (alive) setConfig({ enabled: false });
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [refresh]);

  const signOut = useCallback(async () => {
    try { await customerApi.signOut(); } catch (_) { /* ignore */ }
    setAccount(null);
    setDevCode(null);
  }, []);

  const value = useMemo(() => ({ config, account, setAccount, loading, refresh, signOut, devCode, setDevCode }),
    [config, account, loading, refresh, signOut, devCode]);
  return <CustomerContext.Provider value={value}>{children}</CustomerContext.Provider>;
}

export function useCustomer() {
  const ctx = useContext(CustomerContext);
  if (!ctx) throw new Error("useCustomer must be used inside <CustomerProvider>");
  return ctx;
}
