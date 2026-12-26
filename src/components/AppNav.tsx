"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";

interface AppNavProps {
  authenticated?: boolean;
  rightSlot?: React.ReactNode;
}

const NAV_LINKS = [
  { href: "/chat", label: "Genie Chat" },
  { href: "/discover", label: "Discover" },
  { href: "/group", label: "Group" },
  { href: "/orders", label: "Orders" },
  { href: "/profile", label: "Profile" },
];

export function TwiggyBrandLogo() {
  return (
    <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#E8520E] text-white shadow-xs">
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="h-4 w-4"
        aria-hidden="true"
      >
        <path d="M12 3c2.5 3.5 5 6 5 9.5a5 5 0 0 1-10 0C7 9 9.5 6.5 12 3Z" />
        <path d="M12 13v4" />
      </svg>
    </span>
  );
}

export function AppNav({ authenticated = true, rightSlot }: AppNavProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);

  async function handleSignOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <header className="sticky top-0 z-30 shrink-0 border-b border-[var(--hairline)] bg-[var(--canvas)]/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-5">
          <Link
            href="/"
            className="flex items-center gap-2.5 rounded-lg focus:outline-2 focus:outline-offset-2 focus:outline-[var(--accent)]"
          >
            <TwiggyBrandLogo />
            <span className="font-display text-lg font-semibold tracking-tight whitespace-nowrap text-[var(--ink)]">
              Twiggy<span className="hidden min-[380px]:inline"> Genie</span>
            </span>
          </Link>

          <nav aria-label="Main navigation" className="hidden items-center gap-1 lg:flex">
            {NAV_LINKS.map((item) => {
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition focus:outline-2 focus:outline-offset-2 focus:outline-[var(--accent)] ${
                    active
                      ? "bg-[var(--send-bg)] text-[var(--send-ink)]"
                      : "text-[var(--ink-muted)] hover:bg-[var(--surface-warm)] hover:text-[var(--ink)]"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2">
          {rightSlot}
          {authenticated ? (
            <button
              type="button"
              onClick={handleSignOut}
              className="hidden min-h-11 rounded-full border border-[var(--control-border)] bg-[var(--surface)] px-4 py-2.5 text-sm font-semibold text-[var(--ink)] transition hover:bg-[var(--surface-warm)] focus:outline-2 focus:outline-offset-2 focus:outline-[var(--accent)] lg:inline-flex"
            >
              Sign out
            </button>
          ) : (
            <div className="hidden items-center gap-2 lg:flex">
              <Link
                href="/login"
                className="rounded-full border border-[var(--control-border)] bg-[var(--surface)] px-4 py-1.5 text-xs font-semibold text-[var(--ink)] transition hover:bg-[var(--surface-warm)]"
              >
                Sign in
              </Link>
              <Link
                href="/signup"
                className="bg-action rounded-full px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--action-hover)]"
              >
                Sign up
              </Link>
            </div>
          )}

          <button
            type="button"
            aria-label="Toggle navigation menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((prev) => !prev)}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[var(--control-border)] bg-[var(--surface)] p-2 text-[var(--ink)] lg:hidden"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d={menuOpen ? "M6 18L18 6M6 6l12 12" : "M4 6h16M4 12h16M4 18h16"} />
            </svg>
          </button>
        </div>
      </div>

      {menuOpen && (
        <nav
          aria-label="Mobile navigation"
          className="flex flex-col gap-1 border-t border-[var(--hairline)] bg-[var(--canvas)] px-4 py-3 lg:hidden"
        >
          {NAV_LINKS.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMenuOpen(false)}
                className={`rounded-full px-3.5 py-2 text-sm font-medium ${
                  active
                    ? "bg-[var(--send-bg)] text-[var(--send-ink)]"
                    : "text-[var(--ink-muted)] hover:bg-[var(--surface-warm)]"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
          {authenticated ? (
            <button
              type="button"
              onClick={handleSignOut}
              className="mt-1 rounded-full border border-[var(--control-border)] bg-[var(--surface)] px-3.5 py-2 text-left text-sm font-medium text-[var(--ink)]"
            >
              Sign out
            </button>
          ) : (
            <div className="mt-1 flex gap-2">
              <Link
                href="/login"
                className="flex-1 rounded-full border border-[var(--control-border)] bg-[var(--surface)] px-3.5 py-2 text-center text-sm font-medium text-[var(--ink)]"
              >
                Sign in
              </Link>
              <Link
                href="/signup"
                className="bg-action flex-1 rounded-full px-3.5 py-2.5 text-center text-sm font-medium text-white"
              >
                Sign up
              </Link>
            </div>
          )}
        </nav>
      )}
    </header>
  );
}
