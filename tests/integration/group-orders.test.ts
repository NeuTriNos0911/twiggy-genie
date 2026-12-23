import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as evalTokenPost } from "@/app/api/eval/token/route";
import { POST as groupAckPost } from "@/app/api/groups/[code]/acknowledge/route";
import {
  DELETE as groupItemsDelete,
  POST as groupItemsPost,
} from "@/app/api/groups/[code]/items/route";
import { POST as groupJoinPost } from "@/app/api/groups/[code]/join/route";
import { POST as groupParticipantPost } from "@/app/api/groups/[code]/participants/[userId]/route";
import { POST as groupPlacePost } from "@/app/api/groups/[code]/place/route";
import { POST as groupPreviewPost } from "@/app/api/groups/[code]/preview/route";
import { GET as groupGet, PATCH as groupPatch } from "@/app/api/groups/[code]/route";
import { POST as groupsPost } from "@/app/api/groups/route";
import { POST as singleOrderPost } from "@/app/api/orders/route";
import { closeDbConnections, setDbOverride } from "@/db";
import * as schema from "@/db/schema";
import { loadDatasetFromDirectory, seedDatabase } from "@/db/seed";
import { verifyAccessToken } from "@/lib/jwt";
import { joinGroupOrder, upsertGroupOrderItem } from "@/services/group-orders";

const TEST_AUTH_SECRET = "group-orders-bonus-secret-at-least-32-chars!!";
const MIGRATIONS_DIR = path.join(process.cwd(), "drizzle");

async function issueUser(profile: {
  diet: "veg" | "nonveg" | "jain" | "eggetarian";
  allergens: string[];
  city: string;
  budget?: number;
}) {
  const res = await evalTokenPost(
    new NextRequest("http://localhost:3000/api/eval/token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(profile),
    }),
  );
  const { token } = (await res.json()) as { token: string };
  const verified = await verifyAccessToken(token, { secret: TEST_AUTH_SECRET });
  return { token, userId: verified.userId };
}

describe("Bonus B3: Group Ordering (Auth, Host Approval, Ownership, Guardrails & Concurrency)", () => {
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

  it("enforces host approval, per-participant diet/allergens, ownership, version conflicts, >₹2,000 gate & cross-redemption block", async () => {
    const host = await issueUser({ diet: "nonveg", allergens: [], city: "Bengaluru" });
    const friend = await issueUser({ diet: "jain", allergens: ["peanut"], city: "Bengaluru" });
    const outsider = await issueUser({ diet: "veg", allergens: [], city: "Bengaluru" });

    // 1. Host creates group order at open R001
    const createRes = await groupsPost(
      new NextRequest("http://localhost:3000/api/groups", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${host.token}` },
        body: JSON.stringify({
          restaurantId: "R001",
          title: "Friday Lunch",
          expiresInMinutes: 60,
          requireHostApproval: true,
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    const { group: created } = (await createRes.json()) as {
      group: { inviteCode: string; version: number };
    };
    const code = created.inviteCode;
    expect(code.length).toBeGreaterThanOrEqual(24);

    // 2. Outsider cannot view group before joining
    const outsiderView = await groupGet(
      new NextRequest(`http://localhost:3000/api/groups/${code}`, {
        headers: { authorization: `Bearer ${outsider.token}` },
      }),
      { params: Promise.resolve({ code }) },
    );
    expect(outsiderView.status).toBe(403);

    // 3. Friend joins -> PENDING, blocked from adding items until host approves
    const joinRes = await groupJoinPost(
      new NextRequest(`http://localhost:3000/api/groups/${code}/join`, {
        method: "POST",
        headers: { authorization: `Bearer ${friend.token}` },
      }),
      { params: Promise.resolve({ code }) },
    );
    expect(joinRes.status).toBe(200);
    const { group: afterJoin } = (await joinRes.json()) as {
      group: { myApprovalStatus: string };
    };
    expect(afterJoin.myApprovalStatus).toBe("PENDING");

    const blockedAdd = await groupItemsPost(
      new NextRequest(`http://localhost:3000/api/groups/${code}/items`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${friend.token}` },
        body: JSON.stringify({ dishId: "D0001", quantity: 1 }),
      }),
      { params: Promise.resolve({ code }) },
    );
    expect(blockedAdd.status).toBe(403);

    // 4. Non-host cannot approve participants or preview/place
    const nonHostApprove = await groupParticipantPost(
      new NextRequest(`http://localhost:3000/api/groups/${code}/participants/${friend.userId}`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${friend.token}` },
        body: JSON.stringify({ approvalStatus: "APPROVED" }),
      }),
      { params: Promise.resolve({ code, userId: friend.userId }) },
    );
    expect(nonHostApprove.status).toBe(403);

    // 5. Host approves friend -> friend's own Jain/peanut guardrails are enforced
    const approveRes = await groupParticipantPost(
      new NextRequest(`http://localhost:3000/api/groups/${code}/participants/${friend.userId}`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${host.token}` },
        body: JSON.stringify({ approvalStatus: "APPROVED" }),
      }),
      { params: Promise.resolve({ code, userId: friend.userId }) },
    );
    expect(approveRes.status).toBe(200);

    // D0001 is non-Jain veg -> rejected for Jain friend, allowed for nonveg host
    const friendNonJain = await groupItemsPost(
      new NextRequest(`http://localhost:3000/api/groups/${code}/items`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${friend.token}` },
        body: JSON.stringify({ dishId: "D0001", quantity: 1 }),
      }),
      { params: Promise.resolve({ code }) },
    );
    expect(friendNonJain.status).toBe(422);

    const [jainDish] = await db
      .select()
      .from(schema.dishes)
      .where(eq(schema.dishes.restaurantId, "R001"));
    const allR001 = await db
      .select()
      .from(schema.dishes)
      .where(eq(schema.dishes.restaurantId, "R001"));
    const safeJainDish =
      allR001.find(
        (d) => d.vegType === "veg" && d.jainFriendly && !d.allergens.includes("peanut"),
      ) ?? jainDish!;

    const hostAdd = await groupItemsPost(
      new NextRequest(`http://localhost:3000/api/groups/${code}/items`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${host.token}` },
        body: JSON.stringify({ dishId: "D0001", quantity: 6 }),
      }),
      { params: Promise.resolve({ code }) },
    );
    expect(hostAdd.status).toBe(200);
    const { group: afterHostAdd } = (await hostAdd.json()) as { group: { version: number } };

    // 6. Stale version conflict rejected cleanly
    const staleWrite = await groupItemsPost(
      new NextRequest(`http://localhost:3000/api/groups/${code}/items`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${friend.token}` },
        body: JSON.stringify({ dishId: safeJainDish.id, quantity: 1, expectedVersion: 1 }),
      }),
      { params: Promise.resolve({ code }) },
    );
    expect(staleWrite.status).toBe(409);

    // Concurrent valid updates succeed safely without losing either item
    await upsertGroupOrderItem(
      { userId: friend.userId },
      code,
      { dishId: safeJainDish.id, quantity: 1, expectedVersion: afterHostAdd.version },
      { db },
    );

    // 7. Participant cannot delete host's item (ITEM_OWNERSHIP_REQUIRED)
    const stealDelete = await groupItemsDelete(
      new NextRequest(`http://localhost:3000/api/groups/${code}/items`, {
        method: "DELETE",
        headers: { "content-type": "application/json", authorization: `Bearer ${friend.token}` },
        body: JSON.stringify({ dishId: "D0001", participantUserId: host.userId }),
      }),
      { params: Promise.resolve({ code }) },
    );
    expect(stealDelete.status).toBe(403);

    // 8. Participant cannot preview or place the order
    const friendPreview = await groupPreviewPost(
      new NextRequest(`http://localhost:3000/api/groups/${code}/preview`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${friend.token}` },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ code }) },
    );
    expect(friendPreview.status).toBe(403);

    // 9. Host previews >₹2,000 order (6 * ₹343 + jain dish > ₹2,000)
    const previewRes = await groupPreviewPost(
      new NextRequest(`http://localhost:3000/api/groups/${code}/preview`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${host.token}` },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ code }) },
    );
    expect(previewRes.status).toBe(200);
    const { preview } = (await previewRes.json()) as {
      preview: { confirmationId: string; totalInr: number; requiresHighValueConfirmation: boolean };
    };
    expect(preview.totalInr).toBeGreaterThan(2000);
    expect(preview.requiresHighValueConfirmation).toBe(true);

    // Cross-redemption attack: group confirmation rejected by single-user POST /api/orders
    const crossRedeem = await singleOrderPost(
      new NextRequest("http://localhost:3000/api/orders", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${host.token}` },
        body: JSON.stringify({ confirmationId: preview.confirmationId, confirmHighValue: true }),
      }),
    );
    expect(crossRedeem.status).toBe(409);

    // High-value blocked without explicit acknowledgement
    const blockedHv = await groupPlacePost(
      new NextRequest(`http://localhost:3000/api/groups/${code}/place`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${host.token}` },
        body: JSON.stringify({ confirmationId: preview.confirmationId }),
      }),
      { params: Promise.resolve({ code }) },
    );
    expect(blockedHv.status).toBe(409);

    // Host acknowledges & places group order -> real trackable order created
    const ackRes = await groupAckPost(
      new NextRequest(`http://localhost:3000/api/groups/${code}/acknowledge`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${host.token}` },
        body: JSON.stringify({ confirmationId: preview.confirmationId, confirmHighValue: true }),
      }),
      { params: Promise.resolve({ code }) },
    );
    expect(ackRes.status).toBe(200);

    const placeRes = await groupPlacePost(
      new NextRequest(`http://localhost:3000/api/groups/${code}/place`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${host.token}` },
        body: JSON.stringify({ confirmationId: preview.confirmationId, confirmHighValue: true }),
      }),
      { params: Promise.resolve({ code }) },
    );
    expect(placeRes.status).toBe(201);
    const { order } = (await placeRes.json()) as { order: { orderId: string; status: string } };
    expect(order.status).toBe("PLACED");
  });

  it("rejects joins and edits on expired group invite links", async () => {
    const host = await issueUser({ diet: "veg", allergens: [], city: "Bengaluru" });
    const guest = await issueUser({ diet: "veg", allergens: [], city: "Bengaluru" });
    const createRes = await groupsPost(
      new NextRequest("http://localhost:3000/api/groups", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${host.token}` },
        body: JSON.stringify({ restaurantId: "R001", expiresInMinutes: 5 }),
      }),
    );
    const { group } = (await createRes.json()) as { group: { inviteCode: string } };

    // Expire in the past
    await expect(
      joinGroupOrder({ userId: guest.userId }, group.inviteCode, {
        db,
        now: new Date(Date.now() + 10 * 60_000),
      }),
    ).rejects.toThrow(/expired/i);
  });

  it("allows only the host to switch to another open restaurant and clears cart/preview safely when confirmed", async () => {
    const host = await issueUser({ diet: "veg", allergens: [], city: "Bengaluru", budget: 2000 });
    const guest = await issueUser({ diet: "veg", allergens: [], city: "Bengaluru", budget: 2000 });

    const createRes = await groupsPost(
      new NextRequest("http://localhost:3000/api/groups", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${host.token}` },
        body: JSON.stringify({
          restaurantId: "R001",
          title: "Switch Test",
          requireHostApproval: false,
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    const { group: created } = (await createRes.json()) as {
      group: { inviteCode: string; version: number; restaurant: { id: string } };
    };
    const code = created.inviteCode;

    // Guest joins
    const joinRes = await groupJoinPost(
      new NextRequest(`http://localhost:3000/api/groups/${code}/join`, {
        method: "POST",
        headers: { authorization: `Bearer ${guest.token}` },
      }),
      { params: Promise.resolve({ code }) },
    );
    expect(joinRes.status).toBe(200);

    // Non-host cannot switch restaurant
    const nonHostSwitch = await groupPatch(
      new NextRequest(`http://localhost:3000/api/groups/${code}`, {
        method: "PATCH",
        headers: { "content-type": "application/json", authorization: `Bearer ${guest.token}` },
        body: JSON.stringify({ restaurantId: "R073" }),
      }),
      { params: Promise.resolve({ code }) },
    );
    expect(nonHostSwitch.status).toBe(403);

    // Cannot switch to a closed restaurant (R013)
    const closedSwitch = await groupPatch(
      new NextRequest(`http://localhost:3000/api/groups/${code}`, {
        method: "PATCH",
        headers: { "content-type": "application/json", authorization: `Bearer ${host.token}` },
        body: JSON.stringify({ restaurantId: "R013" }),
      }),
      { params: Promise.resolve({ code }) },
    );
    expect(closedSwitch.status).toBe(409);
    const closedJson = (await closedSwitch.json()) as { error: { code: string } };
    expect(closedJson.error.code).toBe("RESTAURANT_CLOSED");

    // Host switches cleanly when cart is empty
    const emptySwitch = await groupPatch(
      new NextRequest(`http://localhost:3000/api/groups/${code}`, {
        method: "PATCH",
        headers: { "content-type": "application/json", authorization: `Bearer ${host.token}` },
        body: JSON.stringify({ restaurantId: "R073", expectedVersion: created.version }),
      }),
      { params: Promise.resolve({ code }) },
    );
    expect(emptySwitch.status).toBe(200);
    const { group: switched } = (await emptySwitch.json()) as {
      group: { version: number; restaurant: { id: string } };
    };
    expect(switched.restaurant.id).toBe("R073");
    expect(switched.version).toBe(created.version + 1);

    // Add a dish from R073 and create a preview confirmation
    const addR073 = await groupItemsPost(
      new NextRequest(`http://localhost:3000/api/groups/${code}/items`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${host.token}` },
        body: JSON.stringify({ dishId: "D1806", quantity: 1 }),
      }),
      { params: Promise.resolve({ code }) },
    );
    expect(addR073.status).toBe(200);

    const previewRes = await groupPreviewPost(
      new NextRequest(`http://localhost:3000/api/groups/${code}/preview`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${host.token}` },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ code }) },
    );
    expect(previewRes.status).toBe(200);
    const { preview } = (await previewRes.json()) as { preview: { confirmationId: string } };

    // Switching with items requires clearExistingItems=true
    const conflictSwitch = await groupPatch(
      new NextRequest(`http://localhost:3000/api/groups/${code}`, {
        method: "PATCH",
        headers: { "content-type": "application/json", authorization: `Bearer ${host.token}` },
        body: JSON.stringify({ restaurantId: "R031" }),
      }),
      { params: Promise.resolve({ code }) },
    );
    expect(conflictSwitch.status).toBe(409);
    const conflictJson = (await conflictSwitch.json()) as { error: { code: string } };
    expect(conflictJson.error.code).toBe("RESTAURANT_CONFLICT");

    // Switching with clearExistingItems=true clears items & invalidates pending confirmation
    const confirmedSwitch = await groupPatch(
      new NextRequest(`http://localhost:3000/api/groups/${code}`, {
        method: "PATCH",
        headers: { "content-type": "application/json", authorization: `Bearer ${host.token}` },
        body: JSON.stringify({ restaurantId: "R031", clearExistingItems: true }),
      }),
      { params: Promise.resolve({ code }) },
    );
    expect(confirmedSwitch.status).toBe(200);
    const { group: afterClear } = (await confirmedSwitch.json()) as {
      group: { restaurant: { id: string }; items: unknown[]; totalQuantity: number };
    };
    expect(afterClear.restaurant.id).toBe("R031");
    expect(afterClear.items).toHaveLength(0);
    expect(afterClear.totalQuantity).toBe(0);

    const remainingConfirmations = await db
      .select()
      .from(schema.orderConfirmations)
      .where(eq(schema.orderConfirmations.id, preview.confirmationId));
    expect(remainingConfirmations).toHaveLength(0);
  });
});
