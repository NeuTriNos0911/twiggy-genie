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
    <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#EA580C] text-white shadow-xs">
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
    <header className="sticky top-0 z-30 border-b border-[#E6DCCB] bg-[#FFFDF9]/95 backdrop-blur-xs">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-6">
          <Link
            href="/"
            className="flex items-center gap-2.5 rounded-lg focus:outline-2 focus:outline-offset-2 focus:outline-[#EA580C]"
          >
            <TwiggyBrandLogo />
            <span className="text-base font-bold tracking-tight text-[#1C1917]">Twiggy Genie</span>
          </Link>

          <nav aria-label="Main navigation" className="hidden items-center gap-1 md:flex">
            {NAV_LINKS.map((item) => {
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium transition focus:outline-2 focus:outline-offset-2 focus:outline-[#EA580C] ${
                    active
                      ? "bg-[#EA580C] text-white"
                      : "text-[#44403C] hover:bg-[#F5EFE3] hover:text-[#1C1917]"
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
              className="hidden rounded-lg border border-[#D6CBB8] bg-white px-3 py-1.5 text-xs font-semibold text-[#292524] transition hover:bg-[#F5EFE3] focus:outline-2 focus:outline-offset-2 focus:outline-[#EA580C] md:inline-flex"
            >
              Sign out
            </button>
          ) : (
            <div className="hidden items-center gap-2 md:flex">
              <Link
                href="/login"
                className="rounded-lg border border-[#D6CBB8] bg-white px-3 py-1.5 text-xs font-semibold text-[#292524] hover:bg-[#F5EFE3]"
              >
                Sign in
              </Link>
              <Link
                href="/signup"
                className="rounded-lg bg-[#EA580C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#C2410C]"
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
            className="inline-flex items-center rounded-lg border border-[#D6CBB8] bg-white p-2 text-[#1C1917] md:hidden"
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
          className="flex flex-col gap-1 border-t border-[#E6DCCB] bg-[#FFFDF9] px-4 py-3 md:hidden"
        >
          {NAV_LINKS.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMenuOpen(false)}
                className={`rounded-lg px-3 py-2 text-sm font-medium ${
                  active ? "bg-[#EA580C] text-white" : "text-[#292524] hover:bg-[#F5EFE3]"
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
              className="mt-1 rounded-lg border border-[#D6CBB8] px-3 py-2 text-left text-sm font-medium text-[#292524]"
            >
              Sign out
            </button>
          ) : (
            <div className="mt-1 flex gap-2">
              <Link
                href="/login"
                className="flex-1 rounded-lg border border-[#D6CBB8] px-3 py-2 text-center text-sm font-medium"
              >
                Sign in
              </Link>
              <Link
                href="/signup"
                className="flex-1 rounded-lg bg-[#EA580C] px-3 py-2 text-center text-sm font-medium text-white"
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
