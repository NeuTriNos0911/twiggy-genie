"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { TwiggyBrandLogo } from "@/components/AppNav";
import styles from "./chat.module.css";

export interface SessionSummary {
  id: string;
  title: string;
  state: string;
  updatedAt: string;
}

const destinations = [
  {
    href: "/discover",
    label: "Discover meals",
    path: "m21 21-5-5M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14",
  },
  {
    href: "/group",
    label: "Group orders",
    path: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M16 3a4 4 0 0 1 0 8M22 21v-2a4 4 0 0 0-3-3.87M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
  },
  {
    href: "/orders",
    label: "Orders",
    path: "M8 3H5v18l4-2 3 2 3-2 4 2V3h-3M8 3h8v4H8zM8 11h8M8 15h5",
  },
];

export function ConversationSidebar({
  sessions,
  activeSessionId,
  onSelectSession,
  onNewConversation,
  busy,
  onNavigate,
}: {
  sessions: SessionSummary[];
  activeSessionId?: string;
  onSelectSession: (id: string) => void;
  onNewConversation: () => void;
  busy: boolean;
  onNavigate: () => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signOut() {
    setSigningOut(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error("Sign out failed");
      router.push("/login");
      router.refresh();
    } catch {
      setError("Couldn’t sign out. Please try again.");
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <div className={styles.sidebarContent}>
      <Link href="/chat" onClick={onNavigate} className={styles.brand}>
        <TwiggyBrandLogo />
        <span>Twiggy Genie</span>
      </Link>
      <nav aria-label="Workspace navigation" className={styles.nav}>
        <button
          type="button"
          onClick={onNewConversation}
          disabled={busy}
          className={styles.navItem}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m16 3 5 5-12 12H4v-5L16 3ZM14 5l5 5M12 3H4a1 1 0 0 0-1 1v8" />
          </svg>
          <span className="whitespace-nowrap">New chat</span>
        </button>
        {destinations.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={pathname.startsWith(item.href) ? "page" : undefined}
            className={`${styles.navItem} ${pathname.startsWith(item.href) ? styles.selected : ""}`}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d={item.path} />
            </svg>
            {item.label}
          </Link>
        ))}
      </nav>
      <div className={styles.history}>
        <h2 className={styles.historyHeading}>Recent chats</h2>
        {sessions.length === 0 ? (
          <p className="px-3 py-2 text-[13px] text-[var(--workspace-muted)]">
            Your conversations will appear here.
          </p>
        ) : (
          <ul>
            {sessions.map((session) => (
              <li key={session.id}>
                <button
                  type="button"
                  onClick={() => onSelectSession(session.id)}
                  disabled={busy}
                  aria-current={activeSessionId === session.id ? "page" : undefined}
                  title={session.title}
                  className={`${styles.historyItem} ${activeSessionId === session.id ? styles.selected : ""}`}
                >
                  <span className={styles.historyTitle}>{session.title}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className={styles.account}>
        <Link
          href="/profile"
          onClick={onNavigate}
          className={`${styles.navItem} ${pathname === "/profile" ? styles.selected : ""}`}
          aria-current={pathname === "/profile" ? "page" : undefined}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
          >
            <circle cx="12" cy="8" r="4" />
            <path d="M4 21v-2a8 8 0 0 1 16 0v2" />
          </svg>
          Profile & preferences
        </Link>
        <button
          type="button"
          onClick={signOut}
          disabled={signingOut}
          className={`${styles.navItem} ${styles.muted}`}
        >
          {signingOut ? "Signing out…" : "Sign out"}
        </button>
        {error && (
          <p role="alert" className="px-3 text-[13px] text-[var(--error-ink)]">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
