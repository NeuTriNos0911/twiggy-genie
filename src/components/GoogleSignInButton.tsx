"use client";

import { useEffect, useState } from "react";

interface GoogleSignInButtonProps {
  nextPath?: string;
}

export function GoogleSignInButton({ nextPath = "/chat" }: GoogleSignInButtonProps) {
  const [googleEnabled, setGoogleEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/providers")
      .then(async (res) => {
        if (!active || !res.ok) return;
        const json = (await res.json()) as { google?: { enabled?: boolean } };
        if (active) {
          setGoogleEnabled(Boolean(json.google?.enabled));
        }
      })
      .catch(() => {
        // Leave unknown gracefully
      });
    return () => {
      active = false;
    };
  }, []);

  const href = `/api/auth/google?next=${encodeURIComponent(nextPath)}`;

  return (
    <div className="flex flex-col gap-1.5">
      <a
        href={href}
        data-testid="google-sso-btn"
        className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-[var(--control-border)] bg-[var(--surface)] px-4 py-2.5 text-sm font-semibold text-[var(--ink)] shadow-xs transition hover:bg-[var(--surface-warm)] focus:outline-2 focus:outline-offset-2 focus:outline-[var(--accent)]"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
          <path
            fill="#4285F4"
            d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
          />
          <path
            fill="#34A853"
            d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
          />
          <path
            fill="#FBBC05"
            d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
          />
          <path
            fill="#EA4335"
            d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
          />
        </svg>
        Continue with Google
      </a>
      {googleEnabled === false && (
        <p className="text-center text-[11px] text-[var(--workspace-muted)]">
          Google SSO credentials are not yet configured on this server.
        </p>
      )}
    </div>
  );
}
