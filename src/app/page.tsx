import Link from "next/link";

const ARCHITECTURE_PILLARS = [
  {
    title: "Twiggy Commerce API",
    phase: "Phase 1–2",
    description:
      "Serverless REST API backed by Neon PostgreSQL and Drizzle ORM for normalized users, profiles, addresses, 120 restaurants, 3,000 dishes, carts, and orders.",
  },
  {
    title: "Authenticated MCP Server",
    phase: "Phase 3",
    description:
      "Remote Streamable HTTP MCP endpoint at /mcp with per-user JWT Bearer isolation, typed Zod contracts, and code-enforced confirmation flows.",
  },
  {
    title: "Genie AI Agent",
    phase: "Phase 4",
    description:
      "Multi-turn conversational ordering assistant built on the Vercel AI SDK that consumes the exact same MCP tools and never bypasses guardrails.",
  },
];

const PLANNED_ENDPOINTS = [
  {
    method: "GET",
    path: "/api/health",
    status: "Live (Phase 0)",
    detail: "Service health and non-secret readiness checks.",
  },
  {
    method: "POST",
    path: "/api/auth/signup · /login · /logout",
    status: "Live (Phase 1)",
    detail: "scrypt password auth, HS256 JWT Bearer tokens, HttpOnly cookies, and revocation.",
  },
  {
    method: "GET / PATCH",
    path: "/api/profile",
    status: "Live (Phase 1)",
    detail: "Isolated user profile, diet, allergens, budget, and delivery coordinates.",
  },
  {
    method: "POST",
    path: "/api/eval/token",
    status: "Live (Phase 1)",
    detail: 'Creates a fresh isolated test user from a JSON profile and returns {"token": "..."}.',
  },
  {
    method: "GET / POST / PATCH / DELETE",
    path: "/api/restaurants · /api/cart · /api/orders",
    status: "Live (Phase 2)",
    detail:
      "Search, menus, transactional single-restaurant carts, confirmed orders, and lifecycle simulator.",
  },
  {
    method: "POST / GET / DELETE",
    path: "/mcp",
    status: "Live (Phase 3)",
    detail: "Remote Streamable HTTP MCP server exposing 8 mandatory + 3 cart commerce tools.",
  },
  {
    method: "POST / GET",
    path: "/api/chat · /api/chat/sessions",
    status: "Live (Phase 4)",
    detail: "Streaming Genie agent consuming /mcp with server-enforced confirmation gate.",
  },
];

const MCP_TOOLS = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "place_order",
  "track_order",
  "cancel_order",
  "update_cart_item",
  "remove_from_cart",
  "replace_cart_item",
];

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-12 px-6 py-16 sm:px-10">
      <header className="flex flex-col gap-4 border-b border-zinc-200 pb-8 dark:border-zinc-800">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300">
            Phase 4 · Genie AI Agent &amp; Chat Live
          </span>
          <span className="text-xs text-zinc-500 dark:text-zinc-400">
            India AI Open · Round 2 AI Engineer
          </span>
        </div>
        <h1 className="text-4xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
          Twiggy Genie
        </h1>
        <p className="max-w-2xl text-base leading-7 text-zinc-600 dark:text-zinc-400">
          A modular, serverless food-ordering platform combining a shared commerce domain, an
          authenticated remote MCP server, deterministic safety guardrails, and an AI ordering
          agent.
        </p>
        <div className="flex flex-wrap gap-3 pt-2">
          <Link
            href="/chat"
            className="inline-flex items-center rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
          >
            Open Genie Chat
          </Link>
          <Link
            href="/login"
            className="inline-flex items-center rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-800 transition hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            Sign in
          </Link>
          <Link
            href="/signup"
            className="inline-flex items-center rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-800 transition hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            Sign up
          </Link>
          <Link
            href="/api/health"
            className="inline-flex items-center rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-800 transition hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            Check /api/health
          </Link>
        </div>
      </header>

      <section className="grid gap-6 md:grid-cols-3">
        {ARCHITECTURE_PILLARS.map((pillar) => (
          <div
            key={pillar.title}
            className="rounded-xl border border-zinc-200 bg-white p-6 shadow-xs dark:border-zinc-800 dark:bg-zinc-900/60"
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-zinc-950 dark:text-zinc-50">
                {pillar.title}
              </h2>
              <span className="rounded bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                {pillar.phase}
              </span>
            </div>
            <p className="text-sm leading-6 text-zinc-600 dark:text-zinc-400">
              {pillar.description}
            </p>
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
          Required API &amp; MCP Contract
        </h2>
        <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900/60">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-xs tracking-wide text-zinc-500 uppercase dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">Method</th>
                <th className="px-4 py-3 font-medium">Endpoint</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Purpose</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {PLANNED_ENDPOINTS.map((endpoint) => (
                <tr key={endpoint.path}>
                  <td className="px-4 py-3 font-mono text-xs text-zinc-700 dark:text-zinc-300">
                    {endpoint.method}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-zinc-950 dark:text-zinc-50">
                    {endpoint.path}
                  </td>
                  <td className="px-4 py-3 text-xs text-zinc-600 dark:text-zinc-400">
                    {endpoint.status}
                  </td>
                  <td className="px-4 py-3 text-zinc-600 dark:text-zinc-400">{endpoint.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
          Mandatory MCP Tools (8)
        </h2>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {MCP_TOOLS.map((tool) => (
            <li
              key={tool}
              className="rounded-lg border border-zinc-200 bg-white px-4 py-3 font-mono text-xs font-medium text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-200"
            >
              {tool}
            </li>
          ))}
        </ul>
      </section>

      <footer className="mt-auto border-t border-zinc-200 pt-6 text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
        Architecture and specifications are documented in README.md, REQUIREMENTS.md,
        ARCHITECTURE.md, MCP_CONTRACT.md, IMPLEMENTATION_PLAN.md, and EVAL_PLAN.md.
      </footer>
    </main>
  );
}
