import Link from "next/link";
import { AppNav } from "@/components/AppNav";

const ARCHITECTURE_PILLARS = [
  {
    title: "Twiggy Commerce API",
    phase: "Phase 1–2",
    description:
      "Serverless REST API backed by Neon PostgreSQL and Drizzle ORM for 120 restaurants, 3,000 dishes, Haversine ETA, and persistent order state.",
  },
  {
    title: "Authenticated MCP Server",
    phase: "Phase 3",
    description:
      "Remote Streamable HTTP /mcp endpoint with JWT Bearer isolation, typed input/output Zod contracts, and replay-proof confirmation binding.",
  },
  {
    title: "Genie AI Agent",
    phase: "Phase 4–6",
    description:
      "Natural-language assistant consuming the exact same /mcp tools with server-enforced dietary, allergen, budget, and confirmation gates.",
  },
];

const LIVE_ENDPOINTS = [
  {
    method: "GET",
    path: "/api/health",
    status: "Live",
    detail: "Service readiness and non-secret configuration checks.",
  },
  {
    method: "POST",
    path: "/api/eval/token",
    status: "Live",
    detail: 'Creates an isolated test user from a JSON profile and returns {"token": "..."}.',
  },
  {
    method: "POST / GET / DELETE",
    path: "/mcp",
    status: "Live",
    detail: "Remote Streamable HTTP MCP server exposing 8 mandatory + 3 cart commerce tools.",
  },
  {
    method: "POST / GET",
    path: "/api/chat · /api/chat/sessions",
    status: "Live",
    detail: "Streaming Genie agent consuming /mcp with server-enforced confirmation gate.",
  },
  {
    method: "GET / POST / PATCH / DELETE",
    path: "/api/restaurants · /api/cart · /api/orders · /api/orders/[id]/stream",
    status: "Live",
    detail: "Search, menus, transactional carts, confirmed orders, and live SSE order tracking.",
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
    <div className="flex min-h-full flex-col bg-[#FCF9F2] text-[#1C1917]">
      <AppNav authenticated={false} />

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-12 px-6 py-12 sm:px-10">
        <header className="flex flex-col gap-5 rounded-3xl border border-[#E6DCCB] bg-[#FFFDF9] p-8 shadow-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center rounded-full border border-emerald-200 bg-[#ECFDF5] px-3 py-1 text-xs font-semibold text-[#15803D]">
              Genie Web Experience · Live
            </span>
            <span className="text-xs font-medium text-[#78716C]">
              India AI Open · Round 2 AI Engineer
            </span>
          </div>
          <h1 className="text-4xl font-bold tracking-tight text-[#1C1917] sm:text-5xl">
            Twiggy Genie
          </h1>
          <p className="max-w-2xl text-base leading-7 text-[#57534E]">
            Order food across 6 Indian cities through a conversational AI assistant backed by an
            authenticated remote MCP server and deterministic code-enforced allergen, dietary, and
            high-value guardrails.
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <Link
              href="/chat"
              className="inline-flex items-center rounded-xl bg-[#EA580C] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#C2410C]"
            >
              Open Genie Chat
            </Link>
            <Link
              href="/discover"
              className="inline-flex items-center rounded-xl border border-[#D6CBB8] bg-white px-5 py-2.5 text-sm font-semibold text-[#1C1917] transition hover:bg-[#F5EFE3]"
            >
              Discover Restaurants
            </Link>
            <Link
              href="/orders"
              className="inline-flex items-center rounded-xl border border-[#D6CBB8] bg-white px-5 py-2.5 text-sm font-semibold text-[#1C1917] transition hover:bg-[#F5EFE3]"
            >
              Track Orders
            </Link>
            <Link
              href="/signup"
              className="inline-flex items-center rounded-xl border border-[#D6CBB8] bg-[#F5EFE3] px-5 py-2.5 text-sm font-semibold text-[#1C1917] transition hover:bg-[#EBE1D0]"
            >
              Create Account
            </Link>
            <Link
              href="/api/health"
              className="inline-flex items-center rounded-xl px-4 py-2.5 text-sm font-medium text-[#57534E] underline hover:text-[#1C1917]"
            >
              /api/health
            </Link>
          </div>
        </header>

        <section className="grid gap-6 md:grid-cols-3">
          {ARCHITECTURE_PILLARS.map((pillar) => (
            <div
              key={pillar.title}
              className="rounded-2xl border border-[#E6DCCB] bg-[#FFFDF9] p-6 shadow-xs"
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#1C1917]">{pillar.title}</h2>
                <span className="rounded-full bg-[#F5EFE3] px-2.5 py-0.5 text-[11px] font-semibold text-[#57534E]">
                  {pillar.phase}
                </span>
              </div>
              <p className="text-sm leading-6 text-[#57534E]">{pillar.description}</p>
            </div>
          ))}
        </section>

        <section className="flex flex-col gap-4">
          <h2 className="text-xl font-bold tracking-tight text-[#1C1917]">
            Live API &amp; MCP Endpoints
          </h2>
          <div className="overflow-x-auto rounded-2xl border border-[#E6DCCB] bg-[#FFFDF9]">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#E6DCCB] bg-[#F5EFE3] text-xs tracking-wide text-[#57534E] uppercase">
                <tr>
                  <th className="px-4 py-3 font-semibold">Method</th>
                  <th className="px-4 py-3 font-semibold">Endpoint</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Purpose</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6DCCB]">
                {LIVE_ENDPOINTS.map((endpoint) => (
                  <tr key={endpoint.path}>
                    <td className="px-4 py-3 font-mono text-xs text-[#57534E]">
                      {endpoint.method}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-[#1C1917]">
                      {endpoint.path}
                    </td>
                    <td className="px-4 py-3 text-xs font-semibold text-[#15803D]">
                      {endpoint.status}
                    </td>
                    <td className="px-4 py-3 text-[#57534E]">{endpoint.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-bold tracking-tight text-[#1C1917]">
            Authenticated MCP Tool Surface (`/mcp`)
          </h2>
          <div className="flex flex-wrap gap-2">
            {MCP_TOOLS.map((tool) => (
              <code
                key={tool}
                className="rounded-lg border border-[#E6DCCB] bg-[#FFFDF9] px-3 py-1.5 font-mono text-xs font-medium text-[#292524]"
              >
                {tool}
              </code>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
