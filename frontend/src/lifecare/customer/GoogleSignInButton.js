// "Sign in with Google" using Google Identity Services (popup). The server checks the ID token,
// its audience and a one-time nonce bound to this browser.
import React, { useEffect, useRef, useState } from "react";
import { Alert, Box, CircularProgress } from "@mui/material";
import customerApi from "./customerApi";

const GIS_SRC = "https://accounts.google.com/gsi/client";

function loadGis() {
  if (window.google?.accounts?.id) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${GIS_SRC}"]`);
    const script = existing || document.createElement("script");
    script.addEventListener("load", () => resolve());
    script.addEventListener("error", () => reject(new Error("Google sign-in could not load")));
    if (!existing) {
      script.src = GIS_SRC;
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
  });
}

export default function GoogleSignInButton({ clientId, onCredential, disabled }) {
  const ref = useRef(null);
  const [error, setError] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [nonce] = await Promise.all([customerApi.nonce(), loadGis()]);
        if (!alive || !ref.current) return;
        window.google.accounts.id.initialize({
          client_id: clientId,
          nonce,
          ux_mode: "popup",
          auto_select: false,
          callback: (resp) => resp?.credential && onCredential(resp.credential),
        });
        window.google.accounts.id.renderButton(ref.current, {
          theme: "outline", size: "large", shape: "pill", text: "continue_with", logo_alignment: "left", width: 300, locale: "en-GB",
        });
        setReady(true);
      } catch (err) {
        if (alive) setError(err.message || "Google sign-in could not load");
      }
    })();
    return () => { alive = false; };
  }, [clientId, onCredential]);

  return (
    <Box sx={{ display: "grid", justifyItems: "center", gap: 1.5, opacity: disabled ? 0.5 : 1, pointerEvents: disabled ? "none" : "auto" }}>
      {!ready && !error && <CircularProgress size={28} />}
      <div ref={ref} />
      {error && <Alert severity="error" sx={{ width: "100%" }}>{error}</Alert>}
    </Box>
  );
}
