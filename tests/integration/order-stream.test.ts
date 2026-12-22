import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as evalTokenPost } from "@/app/api/eval/token/route";
import { GET as orderStreamGet } from "@/app/api/orders/[id]/stream/route";
import { closeDbConnections, setDbOverride } from "@/db";
import * as schema from "@/db/schema";
import { loadDatasetFromDirectory, seedDatabase } from "@/db/seed";
import { verifyAccessToken } from "@/lib/jwt";
import { addCartItem } from "@/services/cart";
import { cancelOrder, placeOrder, previewOrder } from "@/services/orders";

const TEST_AUTH_SECRET = "order-stream-sse-test-secret-at-least-32-chars!";
const MIGRATIONS_DIR = path.join(process.cwd(), "drizzle");

async function issueUser() {
  const res = await evalTokenPost(
    new NextRequest("http://localhost:3000/api/eval/token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ diet: "veg", allergens: [], city: "Bengaluru" }),
    }),
  );
  const { token } = (await res.json()) as { token: string };
  const verified = await verifyAccessToken(token, { secret: TEST_AUTH_SECRET });
  return { token, userId: verified.userId };
}

describe("Phase 6 (G3) Authenticated Order SSE Stream (/api/orders/[id]/stream)", () => {
  let pgClient: PGlite;
  let db: PgliteDatabase<typeof schema>;
  let prevAuthSecret: string | undefined;

  beforeAll(async () => {
    prevAuthSecret = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = TEST_AUTH_SECRET;

    pgClient = new PGlite();
    db = drizzle(pgClient, { schema });
    await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
    await seedDatabase(db, loadDatasetFromDirectory());
    setDbOverride(db);
  });

  afterAll(async () => {
    setDbOverride(null);
    await closeDbConnections();
    await pgClient.close();
    if (prevAuthSecret === undefined) {
      delete process.env.AUTH_SECRET;
    } else {
      process.env.AUTH_SECRET = prevAuthSecret;
    }
  });

  it("rejects unauthenticated and cross-user SSE stream requests", async () => {
    const alice = await issueUser();
    const bob = await issueUser();

    await addCartItem({ userId: alice.userId }, { dishId: "D0001", quantity: 1 }, { db });
    const preview = await previewOrder({ userId: alice.userId }, {}, { db });
    const order = await placeOrder(
      { userId: alice.userId },
      { confirmationId: preview.confirmationId },
      { db },
    );

    const unauth = await orderStreamGet(
      new NextRequest(`http://localhost:3000/api/orders/${order.orderId}/stream`),
      { params: Promise.resolve({ id: order.orderId }) },
    );
    expect(unauth.status).toBe(401);

    const crossUser = await orderStreamGet(
      new NextRequest(`http://localhost:3000/api/orders/${order.orderId}/stream`, {
        headers: { authorization: `Bearer ${bob.token}` },
      }),
      { params: Promise.resolve({ id: order.orderId }) },
    );
    expect(crossUser.status).toBe(404);
  });

  it("streams order state events cleanly and closes on terminal CANCELLED order", async () => {
    const user = await issueUser();
    await addCartItem({ userId: user.userId }, { dishId: "D0001", quantity: 1 }, { db });
    const preview = await previewOrder({ userId: user.userId }, {}, { db });
    const placed = await placeOrder(
      { userId: user.userId },
      { confirmationId: preview.confirmationId },
      { db },
    );
    await cancelOrder(
      { userId: user.userId },
      placed.orderId,
      { reason: "SSE close check" },
      { db },
    );

    const res = await orderStreamGet(
      new NextRequest(`http://localhost:3000/api/orders/${placed.orderId}/stream`, {
        headers: { authorization: `Bearer ${user.token}` },
      }),
      { params: Promise.resolve({ id: placed.orderId }) },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");

    const sseBody = await res.text();
    expect(sseBody).toContain("event: order");
    expect(sseBody).toContain("CANCELLED");
    expect(sseBody).toContain(placed.orderId);
  });
});
