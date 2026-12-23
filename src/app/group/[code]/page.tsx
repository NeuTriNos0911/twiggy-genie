"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { AppNav } from "@/components/AppNav";

interface GroupParticipant {
  userId: string;
  name: string;
  role: "HOST" | "PARTICIPANT";
  approvalStatus: "APPROVED" | "PENDING" | "REJECTED";
  joinedAt: string;
  approvedAt: string | null;
}

interface GroupItem {
  id: string;
  dishId: string;
  name: string;
  vegType: string;
  jainFriendly: boolean;
  allergens: string[];
  participantUserId: string;
  participantName: string;
  quantity: number;
  unitPriceInr: number;
  lineTotalInr: number;
  canRemove: boolean;
}

interface GroupDetail {
  id: string;
  inviteCode: string;
  title: string;
  status: string;
  requireHostApproval: boolean;
  version: number;
  expiresAt: string;
  isExpired: boolean;
  isHost: boolean;
  myApprovalStatus: "APPROVED" | "PENDING" | "REJECTED";
  placedOrderId: string | null;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    isOpen: boolean;
  };
  participants: GroupParticipant[];
  items: GroupItem[];
  totalQuantity: number;
  subtotalInr: number;
  totalInr: number;
  etaMinutes: number | null;
  exceedsHighValueThreshold: boolean;
  crossContaminationDisclaimer: string;
}

interface GroupPreview {
  confirmationId: string;
  groupOrderId: string;
  inviteCode: string;
  groupVersion: number;
  expiresAt: string;
  restaurant: { id: string; name: string; city: string; isOpen: boolean };
  deliveryAddress: string;
  items: Array<{
    dishId: string;
    name: string;
    quantity: number;
    unitPriceInr: number;
    lineTotalInr: number;
  }>;
  subtotalInr: number;
  totalInr: number;
  etaMinutes: number;
  defaultBudgetInr: number | null;
  orderBudgetInr: number | null;
  requiresDefaultBudgetConfirmation: boolean;
  requiresHighValueConfirmation: boolean;
  crossContaminationDisclaimer: string;
}

interface MenuDish {
  id: string;
  name: string;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  priceInr: number;
  safeForUser: boolean;
  blockedReasons: string[];
}

function GroupOrderDetailContent() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const code = params.code;

  const [group, setGroup] = useState<GroupDetail | null>(null);
  const [menu, setMenu] = useState<MenuDish[]>([]);
  const [needsJoin, setNeedsJoin] = useState(false);
  const [joinClosedReason, setJoinClosedReason] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [preview, setPreview] = useState<GroupPreview | null>(null);
  const [highValueChecked, setHighValueChecked] = useState(false);
  const [budgetChecked, setBudgetChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const loginRedirectUrl = `/login?next=${encodeURIComponent(`/group/${code}`)}`;

  const loadGroup = useCallback(async () => {
    const res = await fetch(`/api/groups/${encodeURIComponent(code)}`);
    if (res.status === 401) {
      router.push(loginRedirectUrl);
      return;
    }
    if (res.status === 403) {
      setNeedsJoin(true);
      setLoading(false);
      return;
    }
    if (!res.ok) {
      const json = (await res.json()) as { error?: { message?: string } };
      setFeedback({ type: "err", text: json.error?.message ?? "Group order not found." });
      setLoading(false);
      return;
    }
    const json = (await res.json()) as { group: GroupDetail };
    setNeedsJoin(false);
    setJoinClosedReason(null);
    setGroup(json.group);
    setLoading(false);

    const menuRes = await fetch(
      `/api/restaurants/${encodeURIComponent(json.group.restaurant.id)}/menu`,
    );
    if (menuRes.ok) {
      const mJson = (await menuRes.json()) as { dishes: MenuDish[] };
      setMenu(mJson.dishes);
    }
  }, [code, loginRedirectUrl, router]);

  useEffect(() => {
    let active = true;
    fetch(`/api/groups/${encodeURIComponent(code)}`)
      .then(async (res) => {
        if (!active) return;
        if (res.status === 401) {
          router.push(loginRedirectUrl);
          return;
        }
        if (res.status === 403) {
          if (active) setNeedsJoin(true);
          return;
        }
        if (!res.ok) {
          const json = (await res.json()) as { error?: { message?: string } };
          if (active) {
            setFeedback({ type: "err", text: json.error?.message ?? "Group order not found." });
          }
          return;
        }
        const json = (await res.json()) as { group: GroupDetail };
        if (!active) return;
        setNeedsJoin(false);
        setJoinClosedReason(null);
        setGroup(json.group);

        const menuRes = await fetch(
          `/api/restaurants/${encodeURIComponent(json.group.restaurant.id)}/menu`,
        );
        if (menuRes.ok && active) {
          const mJson = (await menuRes.json()) as { dishes: MenuDish[] };
          if (active) setMenu(mJson.dishes);
        }
      })
      .catch(() => {
        if (active) setFeedback({ type: "err", text: "Unable to load group order." });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [code, loginRedirectUrl, router]);

  const groupStatus = group?.status;
  const groupExpired = group?.isExpired ?? false;
  const hasMenu = menu.length > 0;

  useEffect(() => {
    if (groupStatus !== "OPEN" || groupExpired || busy || preview !== null) {
      return;
    }
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") {
        return;
      }
      void fetch(`/api/groups/${encodeURIComponent(code)}`)
        .then(async (res) => {
          if (!res.ok) return;
          const json = (await res.json()) as { group: GroupDetail };
          setGroup(json.group);
          if (!hasMenu) {
            const menuRes = await fetch(
              `/api/restaurants/${encodeURIComponent(json.group.restaurant.id)}/menu`,
            );
            if (menuRes.ok) {
              const mJson = (await menuRes.json()) as { dishes: MenuDish[] };
              setMenu(mJson.dishes);
            }
          }
        })
        .catch(() => {
          // Ignore transient background poll errors
        });
    }, 5000);
    return () => clearInterval(interval);
  }, [busy, code, groupExpired, groupStatus, hasMenu, preview]);

  async function handleRefresh() {
    setRefreshing(true);
    try {
      await loadGroup();
    } finally {
      setRefreshing(false);
    }
  }

  async function handleJoin() {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/groups/${encodeURIComponent(code)}/join`, { method: "POST" });
      const json = (await res.json()) as { group?: GroupDetail; error?: { message?: string } };
      if (!res.ok) {
        const message = json.error?.message ?? "Could not join group order.";
        if (res.status === 409 || res.status === 410) {
          setJoinClosedReason(message);
        } else {
          setFeedback({ type: "err", text: message });
        }
        return;
      }
      setJoinClosedReason(null);
      setNeedsJoin(false);
      await loadGroup();
    } finally {
      setBusy(false);
    }
  }

  async function handleApproval(userId: string, approvalStatus: "APPROVED" | "REJECTED") {
    setBusy(true);
    setFeedback(null);
    setPreview(null);
    try {
      const res = await fetch(
        `/api/groups/${encodeURIComponent(code)}/participants/${encodeURIComponent(userId)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ approvalStatus }),
        },
      );
      const json = (await res.json()) as { group?: GroupDetail; error?: { message?: string } };
      if (!res.ok || !json.group) {
        setFeedback({ type: "err", text: json.error?.message ?? "Approval update failed." });
        return;
      }
      setGroup(json.group);
      setFeedback({ type: "ok", text: `Participant marked ${approvalStatus}.` });
    } finally {
      setBusy(false);
    }
  }

  async function handleAddDish(dishId: string) {
    if (!group) return;
    setBusy(true);
    setFeedback(null);
    setPreview(null);
    try {
      const existingQty = group.items.find((i) => i.dishId === dishId && i.canRemove)?.quantity;
      const nextQty = (existingQty ?? 0) + 1;
      const res = await fetch(`/api/groups/${encodeURIComponent(code)}/items`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dishId, quantity: nextQty, expectedVersion: group.version }),
      });
      const json = (await res.json()) as { group?: GroupDetail; error?: { message?: string } };
      if (!res.ok || !json.group) {
        setFeedback({ type: "err", text: json.error?.message ?? "Could not add dish." });
        await loadGroup();
        return;
      }
      setGroup(json.group);
      setFeedback({ type: "ok", text: `Updated your share with dish ${dishId}.` });
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveItem(item: GroupItem) {
    if (!group) return;
    setBusy(true);
    setFeedback(null);
    setPreview(null);
    try {
      const res = await fetch(`/api/groups/${encodeURIComponent(code)}/items`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dishId: item.dishId,
          participantUserId: item.participantUserId,
          expectedVersion: group.version,
        }),
      });
      const json = (await res.json()) as { group?: GroupDetail; error?: { message?: string } };
      if (!res.ok || !json.group) {
        setFeedback({ type: "err", text: json.error?.message ?? "Could not remove item." });
        await loadGroup();
        return;
      }
      setGroup(json.group);
    } finally {
      setBusy(false);
    }
  }

  async function handlePreview() {
    setBusy(true);
    setFeedback(null);
    setHighValueChecked(false);
    setBudgetChecked(false);
    try {
      const res = await fetch(`/api/groups/${encodeURIComponent(code)}/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const json = (await res.json()) as { preview?: GroupPreview; error?: { message?: string } };
      if (!res.ok || !json.preview) {
        setFeedback({ type: "err", text: json.error?.message ?? "Preview failed." });
        return;
      }
      setPreview(json.preview);
    } finally {
      setBusy(false);
    }
  }

  async function handlePlaceGroupOrder() {
    if (!preview) return;
    setBusy(true);
    setFeedback(null);
    try {
      if (preview.requiresHighValueConfirmation || preview.requiresDefaultBudgetConfirmation) {
        const ackRes = await fetch(`/api/groups/${encodeURIComponent(code)}/acknowledge`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            confirmationId: preview.confirmationId,
            ...(preview.requiresHighValueConfirmation ? { confirmHighValue: true } : {}),
            ...(preview.requiresDefaultBudgetConfirmation
              ? { confirmDefaultBudgetExceeded: true }
              : {}),
          }),
        });
        if (!ackRes.ok) {
          const ackErr = (await ackRes.json()) as { error?: { message?: string } };
          setFeedback({ type: "err", text: ackErr.error?.message ?? "Acknowledgement failed." });
          return;
        }
      }

      const res = await fetch(`/api/groups/${encodeURIComponent(code)}/place`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmationId: preview.confirmationId,
          ...(preview.requiresHighValueConfirmation ? { confirmHighValue: true } : {}),
          ...(preview.requiresDefaultBudgetConfirmation
            ? { confirmDefaultBudgetExceeded: true }
            : {}),
        }),
      });
      const json = (await res.json()) as {
        order?: { orderId: string };
        error?: { message?: string };
      };
      if (!res.ok || !json.order) {
        setFeedback({ type: "err", text: json.error?.message ?? "Failed to place group order." });
        return;
      }
      router.push(`/orders/${encodeURIComponent(json.order.orderId)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyInviteLink() {
    if (typeof window === "undefined") return;
    const url = `${window.location.origin}/group/${encodeURIComponent(code)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setFeedback({ type: "ok", text: `Share this invite link: ${url}` });
    }
  }

  const canConfirmPlace =
    preview !== null &&
    (!preview.requiresHighValueConfirmation || highValueChecked) &&
    (!preview.requiresDefaultBudgetConfirmation || budgetChecked);

  return (
    <div className="flex min-h-full flex-col bg-[#FCF9F2]">
      <AppNav authenticated />
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6">
        <div className="flex items-center justify-between gap-2">
          <Link href="/group" className="text-xs font-semibold text-[#57534E] hover:underline">
            ← All Group Orders
          </Link>
          {group && (
            <span className="rounded-full bg-[#F5EFE3] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#15803D]">
              {group.status} · v{group.version}
            </span>
          )}
        </div>

        {feedback && (
          <div
            role={feedback.type === "err" ? "alert" : "status"}
            className={`rounded-xl border px-4 py-2.5 text-xs ${
              feedback.type === "err"
                ? "border-red-200 bg-red-50 text-red-800"
                : "border-emerald-200 bg-emerald-50 text-emerald-900"
            }`}
          >
            {feedback.text}
          </div>
        )}

        {loading ? (
          <div className="rounded-2xl border border-[#E6DCCB] bg-[#FFFDF9] p-8 text-sm text-[#78716C]">
            Loading group order...
          </div>
        ) : needsJoin ? (
          joinClosedReason ? (
            <div className="flex flex-col items-start gap-4 rounded-2xl border border-amber-200 bg-[#FFFDF9] p-6">
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-amber-900">
                Invite Closed
              </span>
              <h1 className="text-xl font-bold text-[#1C1917]">
                This group invite is no longer open
              </h1>
              <p className="text-sm text-[#57534E]">
                {joinClosedReason} Ask the host to create a fresh open group order and share the
                link before placing it.
              </p>
              <Link
                href="/group"
                className="rounded-xl bg-[#EA580C] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#C2410C]"
              >
                Start a New Group Order
              </Link>
            </div>
          ) : (
            <div className="flex flex-col items-start gap-4 rounded-2xl border border-[#E6DCCB] bg-[#FFFDF9] p-6">
              <h1 className="text-xl font-bold text-[#1C1917]">
                You&apos;re invited to a group order
              </h1>
              <p className="text-sm text-[#57534E]">
                Join to add your own items. Your stored dietary and allergen rules will be enforced
                on every dish you add.
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={handleJoin}
                className="rounded-xl bg-[#EA580C] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#C2410C] disabled:opacity-50"
              >
                {busy ? "Joining..." : "Join Group Order"}
              </button>
            </div>
          )
        ) : !group ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
            Group order could not be loaded.
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
            <div className="flex flex-col gap-5">
              <section className="rounded-2xl border border-[#E6DCCB] bg-[#FFFDF9] p-5 shadow-xs">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h1 className="text-2xl font-bold text-[#1C1917]">{group.title}</h1>
                    <p className="text-xs text-[#57534E]">
                      {group.restaurant.name} · {group.restaurant.city} ({group.restaurant.cuisine})
                      · Expires {new Date(group.expiresAt).toLocaleString()}
                    </p>
                    {group.status === "OPEN" && !group.isExpired && (
                      <p className="mt-1 text-[11px] text-[#78716C]">
                        Share this invite link with friends before previewing and placing — once
                        placed, the link closes.
                      </p>
                    )}
                  </div>
                  {group.status === "OPEN" && !group.isExpired ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={refreshing}
                        onClick={handleRefresh}
                        className="rounded-xl border border-[#D6CBB8] bg-white px-3 py-1.5 text-xs font-semibold text-[#57534E] hover:bg-[#F5EFE3] disabled:opacity-50"
                      >
                        {refreshing ? "Refreshing..." : "Refresh"}
                      </button>
                      <button
                        type="button"
                        onClick={handleCopyInviteLink}
                        className="rounded-xl border border-[#D6CBB8] bg-white px-3 py-1.5 text-xs font-semibold text-[#1C1917] hover:bg-[#F5EFE3]"
                      >
                        {copied ? "Copied!" : "Copy Invite Link"}
                      </button>
                    </div>
                  ) : (
                    <span
                      data-testid="group-invite-closed-pill"
                      className="rounded-full bg-[#F5EFE3] px-3 py-1 font-mono text-[11px] font-semibold text-[#78716C]"
                    >
                      Invite closed ({group.status})
                    </span>
                  )}
                </div>

                {group.placedOrderId && (
                  <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                    Order placed!{" "}
                    <Link
                      href={`/orders/${encodeURIComponent(group.placedOrderId)}`}
                      className="font-bold underline"
                    >
                      Track live order →
                    </Link>
                  </div>
                )}

                {group.myApprovalStatus === "PENDING" && (
                  <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    Waiting for host approval before you can add dishes to this group cart.
                  </div>
                )}
              </section>

              <section className="rounded-2xl border border-[#E6DCCB] bg-[#FFFDF9] p-5 shadow-xs">
                <h2 className="mb-3 text-sm font-bold text-[#1C1917]">
                  Participants ({group.participants.length})
                </h2>
                <ul className="space-y-2 text-xs">
                  {group.participants.map((p) => (
                    <li
                      key={p.userId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E6DCCB] bg-white px-3 py-2"
                    >
                      <div>
                        <span className="font-semibold text-[#1C1917]">{p.name}</span>{" "}
                        <span className="font-mono text-[10px] text-[#78716C]">{p.role}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-[#F5EFE3] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#44403C]">
                          {p.approvalStatus}
                        </span>
                        {group.isHost && p.role !== "HOST" && p.approvalStatus !== "APPROVED" && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleApproval(p.userId, "APPROVED")}
                            className="rounded-lg bg-[#15803D] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-green-800"
                          >
                            Approve
                          </button>
                        )}
                        {group.isHost && p.role !== "HOST" && p.approvalStatus !== "REJECTED" && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleApproval(p.userId, "REJECTED")}
                            className="rounded-lg border border-red-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50"
                          >
                            Reject
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>

              {group.status === "OPEN" && group.myApprovalStatus === "APPROVED" && (
                <section className="rounded-2xl border border-[#E6DCCB] bg-[#FFFDF9] p-5 shadow-xs">
                  <h2 className="mb-3 text-sm font-bold text-[#1C1917]">
                    Add Dishes from {group.restaurant.name}
                  </h2>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {menu.map((dish) => (
                      <div
                        key={dish.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-[#E6DCCB] bg-white px-3 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-[#1C1917]">{dish.name}</div>
                          <div className="text-[11px] text-[#57534E]">
                            {dish.vegType}
                            {dish.jainFriendly ? " · Jain" : ""} · ₹{dish.priceInr}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={busy || !dish.safeForUser}
                          onClick={() => handleAddDish(dish.id)}
                          className="shrink-0 rounded-lg bg-[#EA580C] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#C2410C] disabled:opacity-40"
                        >
                          {dish.safeForUser ? "+ Add" : "Blocked"}
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>

            <aside className="flex flex-col gap-4">
              <div className="flex flex-col gap-3 rounded-2xl border border-[#E6DCCB] bg-[#FFFDF9] p-4 shadow-xs">
                <h2 className="text-sm font-bold text-[#1C1917]">
                  Shared Group Cart ({group.totalQuantity} items)
                </h2>
                {group.items.length === 0 ? (
                  <p className="text-xs text-[#78716C]">No dishes added yet.</p>
                ) : (
                  <ul className="space-y-2 text-xs">
                    {group.items.map((item) => (
                      <li
                        key={item.id}
                        className="flex items-start justify-between gap-2 rounded-xl border border-[#E6DCCB] bg-white p-2.5"
                      >
                        <div>
                          <div className="font-semibold text-[#1C1917]">
                            {item.quantity}x {item.name}
                          </div>
                          <div className="text-[11px] text-[#78716C]">
                            Added by {item.participantName}
                          </div>
                        </div>
                        <div className="flex flex-col items-end gap-1">
                          <span className="font-mono font-bold text-[#1C1917]">
                            ₹{item.lineTotalInr}
                          </span>
                          {item.canRemove && group.status === "OPEN" && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleRemoveItem(item)}
                              className="text-[10px] font-semibold text-red-700 hover:underline"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="border-t border-[#E6DCCB] pt-2 text-xs">
                  <div className="flex justify-between font-bold text-[#1C1917]">
                    <span>Total</span>
                    <span className="font-mono">₹{group.totalInr}</span>
                  </div>
                  {group.etaMinutes !== null && (
                    <div className="mt-0.5 text-[11px] text-[#57534E]">
                      Est. delivery: {group.etaMinutes} min
                    </div>
                  )}
                  <p className="mt-1.5 text-[10px] text-[#78716C]">
                    {group.crossContaminationDisclaimer}
                  </p>
                </div>

                {group.isHost && group.status === "OPEN" && group.items.length > 0 && !preview && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handlePreview}
                    className="w-full rounded-xl bg-[#EA580C] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#C2410C] disabled:opacity-50"
                  >
                    {busy ? "Validating..." : "Preview Group Order"}
                  </button>
                )}

                {!group.isHost && group.status === "OPEN" && (
                  <p className="rounded-xl bg-[#F5EFE3] px-3 py-2 text-[11px] text-[#57534E]">
                    Only the host can confirm and place the group order.
                  </p>
                )}
              </div>

              {preview && (
                <div
                  data-testid="group-confirmation-card"
                  className="flex flex-col gap-3 rounded-2xl border-2 border-[#EA580C] bg-white p-4 shadow-sm"
                >
                  <h3 className="text-sm font-bold text-[#1C1917]">Confirm Group Order</h3>
                  <div className="space-y-1 text-xs text-[#44403C]">
                    <div>Deliver to: {preview.deliveryAddress}</div>
                    <div>
                      Total: <strong className="font-mono">₹{preview.totalInr}</strong> · ETA{" "}
                      {preview.etaMinutes}m
                    </div>
                    <div className="font-mono text-[10px] text-[#78716C]">
                      Ref: {preview.confirmationId.slice(0, 8)}...
                    </div>
                  </div>

                  {preview.requiresDefaultBudgetConfirmation && (
                    <label className="flex items-start gap-2 rounded-lg bg-amber-50 p-2 text-[11px] text-amber-900">
                      <input
                        type="checkbox"
                        checked={budgetChecked}
                        onChange={(e) => setBudgetChecked(e.target.checked)}
                        className="mt-0.5 accent-[#EA580C]"
                      />
                      <span>
                        Exceeds host default budget (₹{preview.defaultBudgetInr}). I intentionally
                        approve this total.
                      </span>
                    </label>
                  )}

                  {preview.requiresHighValueConfirmation && (
                    <label className="flex items-start gap-2 rounded-lg bg-orange-50 p-2 text-[11px] font-medium text-[#C2410C]">
                      <input
                        type="checkbox"
                        data-testid="group-high-value-checkbox"
                        checked={highValueChecked}
                        onChange={(e) => setHighValueChecked(e.target.checked)}
                        className="mt-0.5 accent-[#EA580C]"
                      />
                      <span>
                        Total exceeds ₹2,000. I explicitly confirm placing this high-value group
                        order.
                      </span>
                    </label>
                  )}

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setPreview(null)}
                      className="flex-1 rounded-xl border border-[#D6CBB8] bg-white px-3 py-2 text-xs font-semibold text-[#44403C]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={busy || !canConfirmPlace}
                      onClick={handlePlaceGroupOrder}
                      className="flex-1 rounded-xl bg-[#15803D] px-3 py-2 text-xs font-semibold text-white hover:bg-green-800 disabled:opacity-50"
                    >
                      {preview.requiresHighValueConfirmation
                        ? "Confirm High-Value"
                        : "Confirm & Place"}
                    </button>
                  </div>
                </div>
              )}
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}

export default function GroupOrderDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#FCF9F2] text-[#1C1917]">
          <div className="h-16 border-b border-[#E6DCCB] bg-[#FCF9F2]/95" />
          <main className="mx-auto max-w-6xl px-4 py-8">
            <div className="rounded-2xl border border-[#E6DCCB] bg-white p-8 text-sm text-[#57534E]">
              Loading group order…
            </div>
          </main>
        </div>
      }
    >
      <GroupOrderDetailContent />
    </Suspense>
  );
}
