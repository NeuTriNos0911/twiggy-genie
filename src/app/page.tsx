import Image from "next/image";
import Link from "next/link";
import { AppNav, TwiggyBrandLogo } from "@/components/AppNav";

const CRAVING_SHORTCUTS = [
  {
    label: "Spicy veg under ₹300",
    prompt: "Find me something spicy veg under ₹300 within 30 min",
  },
  {
    label: "No-peanut desserts",
    prompt: "Suggest desserts without peanuts under ₹250",
  },
  {
    label: "South Indian breakfast",
    prompt: "Show South Indian veg dishes ready fast",
  },
] as const;

const CUISINE_CARDS = [
  {
    cuisine: "South Indian",
    tagline: "Crisp ghee dosas, steamed idlis, comforting sambar",
    image: "/images/cuisine-south.jpg",
    alt: "Golden crispy South Indian ghee dosa served with a small cup of melted ghee",
  },
  {
    cuisine: "North Indian",
    tagline: "Rich paneer gravies, slow-simmered dal, blistered naan",
    image: "/images/cuisine-north.jpg",
    alt: "Paneer butter masala and butter naan served on a fresh banana leaf",
  },
  {
    cuisine: "Desserts",
    tagline: "Warm gulab jamun, saffron rasmalai, festive sweets",
    image: "/images/cuisine-desserts.webp",
    alt: "Glossy golden gulab jamun soaked in sugar syrup inside a cream ceramic bowl",
  },
] as const;

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;

const ORDER_STEPS = [
  {
    num: "01",
    title: "Say what you feel like",
    body: "Type or speak in English or Hinglish. Mention spice, budget, or delivery time without clicking through nested filter trees.",
  },
  {
    num: "02",
    title: "Every dish checked against your profile",
    body: "Vegetarian, Jain, eggetarian, allergen exclusions, and closed kitchens are filtered in backend code before a dish reaches your cart.",
  },
  {
    num: "03",
    title: "Review & confirm before anything is placed",
    body: "See exact totals, items, and delivery ETA first. Orders above ₹2,000 require an extra explicit confirmation step.",
  },
] as const;

const TRACKING_STAGES = [
  { label: "PLACED", active: true },
  { label: "ACCEPTED", active: true },
  { label: "PREPARING", active: true },
  { label: "OUT FOR DELIVERY", active: false },
  { label: "DELIVERED", active: false },
] as const;

const MCP_TOOLS = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "update_cart_item",
  "remove_from_cart",
  "replace_cart_item",
  "view_cart",
  "preview_order",
  "place_order",
  "list_orders",
  "track_order",
  "cancel_order",
] as const;

export default function Home() {
  return (
    <div className="flex min-h-full flex-col bg-[var(--canvas)] text-[var(--ink)]">
      <AppNav authenticated={false} />

      <main className="flex-1">
        {/* 1. Asymmetric Editorial Hero */}
        <section className="mx-auto grid w-full max-w-7xl items-center gap-10 px-6 pt-12 pb-16 sm:px-8 lg:grid-cols-[1.02fr_0.98fr] lg:gap-14 lg:pt-16 lg:pb-24">
          <div className="flex flex-col gap-6">
            <h1 className="font-display text-4xl leading-[1.06] font-semibold tracking-tight text-[var(--ink)] sm:text-5xl lg:text-[3.6rem]">
              Tell Genie what you&apos;re craving.
            </h1>

            <p className="max-w-xl text-base leading-7 text-[var(--ink-muted)] sm:text-lg">
              Order from 120 kitchens across six Indian cities in plain English or Hinglish. Find
              meals that fit your diet and budget, then review every order before placing it.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/chat"
                className="bg-action inline-flex items-center justify-center rounded-full px-7 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-[var(--action-hover)] focus:outline-2 focus:outline-offset-2 focus:outline-[var(--accent)]"
              >
                Order with Genie
              </Link>
              <Link
                href="/discover"
                className="inline-flex items-center justify-center rounded-full border border-[var(--control-border)] bg-[var(--surface)] px-7 py-3 text-sm font-semibold text-[var(--ink)] transition hover:bg-[var(--surface-warm)] focus:outline-2 focus:outline-offset-2 focus:outline-[var(--ink)]"
              >
                Browse menus
              </Link>
            </div>

            <div className="pt-2">
              <p className="mb-2.5 text-xs font-semibold tracking-wide text-[var(--ink-muted)]">
                Popular cravings to start with
              </p>
              <div className="flex flex-wrap gap-2">
                {CRAVING_SHORTCUTS.map((item) => (
                  <Link
                    key={item.label}
                    href={`/chat?prompt=${encodeURIComponent(item.prompt)}`}
                    className="rounded-full border border-[var(--hairline)] bg-[var(--surface)] px-4 py-1.5 text-xs font-medium text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
            </div>
          </div>

          <div className="relative">
            <div className="relative aspect-[4/3] w-full overflow-hidden rounded-[2rem] border border-[var(--hairline)] bg-[var(--ink)] shadow-lg">
              <Image
                src="/images/hero-spread.jpg"
                alt="Traditional Indian vegetarian thali served on a fresh banana leaf with flatbread, papad, dal, curries, and chutneys"
                fill
                priority
                sizes="(max-width: 1024px) 100vw, 52vw"
                className="object-cover"
              />
            </div>

            <div className="absolute right-5 -bottom-5 left-5 rounded-2xl border border-[var(--hairline)] bg-[var(--surface)]/95 p-4 shadow-md backdrop-blur-xs sm:right-auto sm:max-w-xs">
              <p className="text-sm font-semibold text-[var(--ink)]">
                Veg · No peanuts · Under ₹300
              </p>
              <p className="mt-0.5 text-xs text-[var(--success)]">
                Explicit confirmation before every order
              </p>
            </div>
          </div>
        </section>

        {/* 2. Culinary Showcase & 6-City Bar */}
        <section className="border-t border-[var(--hairline)] bg-[var(--surface)]/60">
          <div className="mx-auto flex w-full max-w-7xl flex-col gap-10 px-6 py-16 sm:px-8 lg:py-20">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div>
                <h2 className="font-display text-3xl font-semibold tracking-tight text-[var(--ink)] sm:text-4xl">
                  From comfort tiffins to late-night sweets
                </h2>
                <p className="mt-2 max-w-xl text-sm leading-6 text-[var(--ink-muted)]">
                  Explore verified kitchens with real prices, spice levels from 0 to 5, and allergen
                  tags checked against your saved profile.
                </p>
              </div>
              <Link
                href="/discover"
                className="shrink-0 text-sm font-semibold text-[var(--accent)] underline-offset-4 hover:underline"
              >
                Explore all kitchens
              </Link>
            </div>

            <div className="grid gap-6 md:grid-cols-3">
              {CUISINE_CARDS.map((card) => (
                <Link
                  key={card.cuisine}
                  href={`/discover?cuisine=${encodeURIComponent(card.cuisine)}`}
                  className="group flex flex-col overflow-hidden rounded-3xl border border-[var(--hairline)] bg-[var(--surface)] transition hover:-translate-y-0.5 hover:border-[var(--control-border)] hover:shadow-md"
                >
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-[var(--surface-warm)]">
                    <Image
                      src={card.image}
                      alt={card.alt}
                      fill
                      sizes="(max-width: 768px) 100vw, 33vw"
                      className="object-cover transition duration-500 group-hover:scale-[1.03]"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5 p-5">
                    <h3 className="font-display text-xl font-semibold text-[var(--ink)]">
                      {card.cuisine}
                    </h3>
                    <p className="text-sm leading-6 text-[var(--ink-muted)]">{card.tagline}</p>
                  </div>
                </Link>
              ))}
            </div>

            <div className="flex flex-col gap-3 rounded-2xl border border-[var(--hairline)] bg-[var(--canvas)] p-5 sm:flex-row sm:items-center sm:justify-between">
              <span className="text-sm font-semibold text-[var(--ink)]">Serving six cities</span>
              <div className="flex flex-wrap gap-2">
                {CITIES.map((city) => (
                  <Link
                    key={city}
                    href={`/discover?city=${encodeURIComponent(city)}`}
                    className="rounded-full border border-[var(--control-border)] bg-[var(--surface)] px-4 py-1.5 text-xs font-semibold text-[var(--ink)] transition hover:bg-[var(--send-bg)] hover:text-[var(--send-ink)]"
                  >
                    {city}
                  </Link>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* 3. Dark Espresso Contrast Band */}
        <section className="bg-[var(--ink)] text-[var(--canvas)]">
          <div className="mx-auto flex w-full max-w-7xl flex-col gap-12 px-6 py-20 sm:px-8 lg:py-24">
            <div className="max-w-2xl">
              <h2 className="font-display text-3xl leading-tight font-semibold tracking-tight text-[var(--canvas)] sm:text-4xl">
                Built so the AI never places a surprise or unsafe order.
              </h2>
              <p className="mt-3 text-base leading-7 text-[#C9C0B5]">
                Genie only recommends dishes it can verify. Cart totals, dietary rules, and order
                confirmations are checked deterministically on the server every single time.
              </p>
            </div>

            <ol className="grid gap-8 md:grid-cols-3">
              {ORDER_STEPS.map((step) => (
                <li key={step.num} className="flex flex-col gap-3 border-t border-white/15 pt-6">
                  <span className="font-mono text-xs font-semibold tracking-widest text-[#FF8C5A]">
                    {step.num}
                  </span>
                  <h3 className="font-display text-xl font-semibold text-[var(--canvas)]">
                    {step.title}
                  </h3>
                  <p className="text-sm leading-6 text-[#C9C0B5]">{step.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* 4. Group Ordering & Live Tracking Split */}
        <section className="mx-auto grid w-full max-w-7xl gap-6 px-6 py-16 sm:px-8 lg:grid-cols-2 lg:py-20">
          <div className="flex flex-col justify-between gap-8 rounded-3xl border border-[var(--hairline)] bg-[var(--surface)] p-8">
            <div className="space-y-3">
              <h2 className="font-display text-2xl font-semibold text-[var(--ink)] sm:text-3xl">
                Order together with one link
              </h2>
              <p className="text-sm leading-6 text-[var(--ink-muted)]">
                Pick any open restaurant across all six cities and share an expiring invite link.
                Each friend adds their own dishes under their own dietary and allergen guardrails,
                while the host reviews and places the final order.
              </p>
            </div>
            <div>
              <Link
                href="/group"
                className="inline-flex items-center rounded-full bg-[var(--send-bg)] px-6 py-2.5 text-sm font-semibold text-[var(--send-ink)] transition hover:bg-[var(--send-bg)]"
              >
                Start a group order
              </Link>
            </div>
          </div>

          <div className="flex flex-col justify-between gap-8 rounded-3xl border border-[var(--hairline)] bg-[var(--surface-warm)] p-8">
            <div className="space-y-4">
              <div className="space-y-2">
                <h2 className="font-display text-2xl font-semibold text-[var(--ink)] sm:text-3xl">
                  Watch every stage live
                </h2>
                <p className="text-sm leading-6 text-[var(--ink-muted)]">
                  Track persisted order timestamps from kitchen acceptance through delivery, and
                  cancel directly from your history while an order is still eligible.
                </p>
              </div>

              <div
                aria-label="Delivery lifecycle stages"
                className="flex flex-wrap items-center gap-2 pt-1"
              >
                {TRACKING_STAGES.map((stage) => (
                  <span
                    key={stage.label}
                    className={`rounded-full px-3 py-1 font-mono text-[10px] font-semibold tracking-wide ${
                      stage.active
                        ? "bg-[var(--leaf)] text-white"
                        : "border border-[var(--control-border)] bg-[var(--surface)]/80 text-[var(--ink-muted)]"
                    }`}
                  >
                    {stage.label}
                  </span>
                ))}
              </div>
            </div>
            <div>
              <Link
                href="/orders"
                className="inline-flex items-center rounded-full border border-[var(--ink)]/20 bg-[var(--surface)] px-6 py-2.5 text-sm font-semibold text-[var(--ink)] transition hover:bg-[var(--send-bg)] hover:text-[var(--send-ink)]"
              >
                Track orders
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* 5. Footer with Collapsed Developer Details */}
      <footer className="border-t border-[var(--hairline)] bg-[var(--surface-warm)]/60">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-6 py-10 sm:px-8">
          <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2.5">
              <TwiggyBrandLogo />
              <span className="font-display text-base font-semibold text-[var(--ink)]">
                Twiggy Genie
              </span>
            </div>

            <nav aria-label="Footer navigation" className="flex flex-wrap gap-5 text-sm">
              <Link href="/chat" className="text-[var(--ink-muted)] hover:text-[var(--ink)]">
                Genie Chat
              </Link>
              <Link href="/discover" className="text-[var(--ink-muted)] hover:text-[var(--ink)]">
                Discover
              </Link>
              <Link href="/group" className="text-[var(--ink-muted)] hover:text-[var(--ink)]">
                Group Orders
              </Link>
              <Link href="/orders" className="text-[var(--ink-muted)] hover:text-[var(--ink)]">
                Orders
              </Link>
              <Link href="/signup" className="text-[var(--ink-muted)] hover:text-[var(--ink)]">
                Create Account
              </Link>
            </nav>
          </div>

          <details className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface)] px-4 py-3 text-xs text-[var(--ink-muted)]">
            <summary className="cursor-pointer font-semibold text-[var(--ink)] select-none">
              Developer &amp; MCP integration
            </summary>
            <div className="mt-4 space-y-4 border-t border-[var(--hairline)] pt-4">
              {/* ui-slop-ignore text-only-feature-grid: Endpoint reference inside the optional developer disclosure. */}
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl bg-[var(--canvas)] p-3">
                  <div className="font-mono font-semibold text-[var(--ink)]">/mcp</div>
                  <p className="mt-1">
                    Authenticated Streamable HTTP MCP server exposing 12 commerce and ordering
                    tools.
                  </p>
                </div>
                <div className="rounded-xl bg-[var(--canvas)] p-3">
                  <div className="font-mono font-semibold text-[var(--ink)]">
                    POST /api/eval/token
                  </div>
                  <p className="mt-1">
                    Creates an isolated test user from a JSON profile and returns a Bearer JWT.
                  </p>
                </div>
                <div className="rounded-xl bg-[var(--canvas)] p-3">
                  <Link
                    href="/api/health"
                    className="font-mono font-semibold text-[var(--accent)] underline"
                  >
                    /api/health
                  </Link>
                  <p className="mt-1">Service readiness and non-secret configuration status.</p>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {MCP_TOOLS.map((tool) => (
                  <code
                    key={tool}
                    className="rounded-lg border border-[var(--hairline)] bg-[var(--canvas)] px-2.5 py-1 font-mono text-[11px] text-[var(--ink)]"
                  >
                    {tool}
                  </code>
                ))}
              </div>
            </div>
          </details>

          <p className="text-[11px] text-[var(--ink-muted)]/80">
            Allergen filtering relies on declared dish metadata and cannot verify kitchen
            cross-contamination. Delivery ETAs are simulated from Haversine distance. Selected
            photographs via Wikimedia Commons (CC BY-SA 4.0 Rajeeb Dutta; CC BY-SA 2.0 Charles
            Haynes) and CC0 public domain collections.
          </p>
        </div>
      </footer>
    </div>
  );
}
