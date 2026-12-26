"use client";

import Link from "next/link";
import Image from "next/image";
import { useParams, useRouter } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import panelStyles from "@/app/chat/panels.module.css";
import { ChatDrawer } from "@/components/ChatDrawer";
import {
  RestaurantCarousel,
  restaurantImage,
  type RestaurantCardData,
} from "@/components/RestaurantCarousel";
import styles from "../group.module.css";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;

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

type RestaurantOption = RestaurantCardData;

function saveSeenMembers(key: string, seen: Set<string>) {
  try {
    sessionStorage.setItem(key, JSON.stringify([...seen]));
  } catch {
    // Keep the in-memory read state when browser storage is unavailable.
  }
}

function GroupOrderDetailContent() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const code = params.code;

  const [group, setGroup] = useState<GroupDetail | null>(null);
  const [menu, setMenu] = useState<MenuDish[]>([]);
  const loadedMenuRestaurantIdRef = useRef<string | null>(null);
  const menuRequestRef = useRef(0);
  const [menuLoading, setMenuLoading] = useState(true);
  const [menuSearch, setMenuSearch] = useState("");
  const [membersOpen, setMembersOpen] = useState(false);
  const [memberUpdates, setMemberUpdates] = useState<GroupParticipant[]>([]);
  const memberReadRef = useRef<{ key: string; seen: Set<string> } | null>(null);
  const membersViewingRef = useRef<string | null>(null);
  const [cartOpen, setCartOpen] = useState(false);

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

  const [pickerOpen, setPickerOpen] = useState<boolean>(false);
  const [pickerCity, setPickerCity] = useState<string>("");
  const [pickerSearch, setPickerSearch] = useState<string>("");
  const [pickerRestaurants, setPickerRestaurants] = useState<RestaurantOption[]>([]);
  const [pickerLoading, setPickerLoading] = useState<boolean>(false);
  const [pendingSwitchRestaurant, setPendingSwitchRestaurant] = useState<RestaurantOption | null>(
    null,
  );

  const loginRedirectUrl = `/login?next=${encodeURIComponent(`/group/${code}`)}`;

  const applyGroup = useCallback((next: GroupDetail) => {
    setGroup(next);
    if (!next.isHost) {
      memberReadRef.current = null;
      setMemberUpdates([]);
      return;
    }
    const hostId = next.participants.find((participant) => participant.role === "HOST")?.userId;
    const key = `twiggy:group-members:v1:${next.id}:${hostId}`;
    if (memberReadRef.current?.key !== key) {
      let stored: unknown = null;
      try {
        stored = JSON.parse(sessionStorage.getItem(key) ?? "null");
      } catch {
        // A first visit, invalid storage or blocked storage uses the current member baseline.
      }
      const saved =
        Array.isArray(stored) && stored.every((id) => typeof id === "string")
          ? (stored as string[])
          : null;
      memberReadRef.current = {
        key,
        seen: new Set(
          saved ??
            next.participants
              .filter((participant) => participant.approvalStatus !== "PENDING")
              .map((participant) => participant.userId),
        ),
      };
      saveSeenMembers(key, memberReadRef.current.seen);
    }
    const read = memberReadRef.current;
    if (
      (membersViewingRef.current === next.id || next.status !== "OPEN" || next.isExpired) &&
      (read.seen.size !== next.participants.length ||
        next.participants.some((participant) => !read.seen.has(participant.userId)))
    ) {
      read.seen = new Set(next.participants.map((participant) => participant.userId));
      saveSeenMembers(key, read.seen);
    }
    setMemberUpdates(
      next.participants.filter(
        (participant) =>
          participant.role !== "HOST" &&
          participant.approvalStatus !== "REJECTED" &&
          !read.seen.has(participant.userId),
      ),
    );
  }, []);

  function openMembers() {
    membersViewingRef.current = group?.id ?? null;
    if (group?.isHost && memberReadRef.current) {
      memberReadRef.current.seen = new Set(
        group.participants.map((participant) => participant.userId),
      );
      saveSeenMembers(memberReadRef.current.key, memberReadRef.current.seen);
    }
    setMemberUpdates([]);
    setMembersOpen(true);
  }

  function closeMembers() {
    membersViewingRef.current = null;
    setMembersOpen(false);
  }

  const loadMenuForRestaurant = useCallback(async (restaurantId: string) => {
    const request = ++menuRequestRef.current;
    setMenuLoading(true);
    try {
      const menuRes = await fetch(`/api/restaurants/${encodeURIComponent(restaurantId)}/menu`);
      if (!menuRes.ok) throw new Error("Could not load this menu.");
      const mJson = (await menuRes.json()) as { dishes: MenuDish[] };
      if (request === menuRequestRef.current) {
        loadedMenuRestaurantIdRef.current = restaurantId;
        setMenu(mJson.dishes);
      }
    } catch {
      if (request === menuRequestRef.current) {
        setMenu([]);
        setFeedback({ type: "err", text: "Could not load this menu. Use Refresh to try again." });
      }
    } finally {
      if (request === menuRequestRef.current) setMenuLoading(false);
    }
  }, []);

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
    applyGroup(json.group);
    setLoading(false);
    await loadMenuForRestaurant(json.group.restaurant.id);
  }, [applyGroup, code, loadMenuForRestaurant, loginRedirectUrl, router]);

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
        applyGroup(json.group);
        setPickerOpen(false);
        setPickerCity(json.group.restaurant.city);

        await loadMenuForRestaurant(json.group.restaurant.id);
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
  }, [applyGroup, code, loadMenuForRestaurant, loginRedirectUrl, router]);

  const groupStatus = group?.status;
  const groupExpired = group?.isExpired ?? false;
  const groupIsHost = group?.isHost ?? false;

  useEffect(() => {
    if (!groupIsHost || groupStatus !== "OPEN" || groupExpired || !pickerOpen || !pickerCity) {
      return;
    }
    let active = true;
    const targetCities = pickerCity === "ALL" ? [...CITIES] : [pickerCity];
    Promise.all(
      targetCities.map((city) =>
        fetch(
          `/api/restaurants?city=${encodeURIComponent(city)}&openOnly=true&limit=50&sortBy=rating`,
        ),
      ),
    )
      .then(async (responses) => {
        if (!active) return;
        const merged: RestaurantOption[] = [];
        const seenIds = new Set<string>();
        for (const res of responses) {
          if (!res.ok) continue;
          const json = (await res.json()) as { results?: RestaurantOption[] };
          for (const r of json.results ?? []) {
            if (!seenIds.has(r.id)) {
              seenIds.add(r.id);
              merged.push(r);
            }
          }
        }
        merged.sort((a, b) => b.rating - a.rating || a.name.localeCompare(b.name));
        if (active) setPickerRestaurants(merged);
      })
      .catch(() => {
        if (active) {
          setFeedback({ type: "err", text: "Unable to load restaurants list right now." });
        }
      })
      .finally(() => {
        if (active) setPickerLoading(false);
      });
    return () => {
      active = false;
    };
  }, [groupExpired, groupIsHost, groupStatus, pickerCity, pickerOpen]);

  useEffect(() => {
    if (groupStatus !== "OPEN" || groupExpired || busy || preview !== null) {
      return;
    }
    let active = true;
    let inFlight = false;
    const interval = setInterval(() => {
      if (inFlight || document.visibilityState !== "visible") {
        return;
      }
      inFlight = true;
      void fetch(`/api/groups/${encodeURIComponent(code)}`)
        .then(async (res) => {
          if (!res.ok) return;
          const json = (await res.json()) as { group: GroupDetail };
          if (!active) return;
          applyGroup(json.group);
          if (loadedMenuRestaurantIdRef.current !== json.group.restaurant.id) {
            await loadMenuForRestaurant(json.group.restaurant.id);
          }
        })
        .catch(() => {
          // Ignore transient background poll errors
        })
        .finally(() => {
          inFlight = false;
        });
    }, 5000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [applyGroup, busy, code, groupExpired, groupStatus, loadMenuForRestaurant, preview]);

  const filteredPickerRestaurants = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    if (!q) return pickerRestaurants;
    return pickerRestaurants.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.cuisine.toLowerCase().includes(q) ||
        r.city.toLowerCase().includes(q),
    );
  }, [pickerRestaurants, pickerSearch]);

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

  async function commitSwitchRestaurant(target: RestaurantOption, clearExistingItems: boolean) {
    if (!group) return;
    setBusy(true);
    setFeedback(null);
    setPreview(null);
    setPendingSwitchRestaurant(null);
    try {
      const res = await fetch(`/api/groups/${encodeURIComponent(code)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          restaurantId: target.id,
          clearExistingItems,
          expectedVersion: group.version,
        }),
      });
      const json = (await res.json()) as { group?: GroupDetail; error?: { message?: string } };
      if (!res.ok || !json.group) {
        setFeedback({
          type: "err",
          text: json.error?.message ?? "Could not switch restaurant.",
        });
        await loadGroup();
        return;
      }
      applyGroup(json.group);
      await loadMenuForRestaurant(json.group.restaurant.id);
      setPickerOpen(false);
      setMenuSearch("");
      setFeedback({
        type: "ok",
        text: `Restaurant updated to ${json.group.restaurant.name}. You can now add dishes below.`,
      });
    } finally {
      setBusy(false);
    }
  }

  function handleSelectRestaurantClick(target: RestaurantOption) {
    if (!group || target.id === group.restaurant.id) return;
    if (group.items.length > 0) {
      setPendingSwitchRestaurant(target);
      return;
    }
    void commitSwitchRestaurant(target, false);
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
      applyGroup(json.group);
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
      applyGroup(json.group);
      const dishName = menu.find((dish) => dish.id === dishId)?.name ?? "Your dish";
      setFeedback({ type: "ok", text: `${dishName} added to the group cart.` });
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
      applyGroup(json.group);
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

  const visibleDishes = menu.filter((dish) =>
    dish.name.toLowerCase().includes(menuSearch.trim().toLowerCase()),
  );
  const feedbackPanel = feedback && (
    <p
      role={feedback.type === "err" ? "alert" : "status"}
      className={styles.notice}
      data-error={feedback.type === "err"}
    >
      {feedback.text}
    </p>
  );
  const pendingMemberUpdates = memberUpdates.filter(
    (participant) => participant.approvalStatus === "PENDING",
  ).length;
  const memberUpdateText =
    memberUpdates.length === 1
      ? `${memberUpdates[0]!.name} ${pendingMemberUpdates ? "requested to join" : "joined"} ${group?.title}.`
      : pendingMemberUpdates === memberUpdates.length
        ? `${memberUpdates.length} people requested to join ${group?.title}.`
        : pendingMemberUpdates === 0
          ? `${memberUpdates.length} people joined ${group?.title}.`
          : `${pendingMemberUpdates} join request${pendingMemberUpdates === 1 ? "" : "s"} and ${memberUpdates.length - pendingMemberUpdates} new member${memberUpdates.length - pendingMemberUpdates === 1 ? "" : "s"} in ${group?.title}.`;

  return (
    <section className={panelStyles.page} aria-label="Group order details">
      <Link
        href="/group"
        className="inline-flex min-h-11 items-center self-start text-sm text-[var(--workspace-muted)] hover:underline"
      >
        ← All group orders
      </Link>
      {!membersOpen && !cartOpen && feedbackPanel}
      {loading ? (
        <p className={styles.notice}>Opening your group…</p>
      ) : needsJoin ? (
        <div className={styles.drawer}>
          <h1 className="font-display font-semibold">
            {joinClosedReason ? "This invite has closed" : "A meal with your people"}
          </h1>
          <p className={styles.subtitle}>
            {joinClosedReason ?? "Join the group to choose your dishes."}
          </p>
          {joinClosedReason ? (
            <Link href="/group" className={`${styles.primary} self-start`}>
              Start a New Group Order
            </Link>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={handleJoin}
              className={`${styles.primary} self-start`}
            >
              {busy ? "Joining…" : "Join Group Order"}
            </button>
          )}
        </div>
      ) : !group ? (
        <div className={styles.notice}>
          <p>Could not open this group.</p>
          <button type="button" onClick={handleRefresh} className={styles.button}>
            Retry
          </button>
        </div>
      ) : (
        <>
          <div className={styles.heading}>
            <div>
              <h1 className="font-display font-semibold">{group.title}</h1>
              <p className={styles.subtitle}>
                {group.participants.length} people ·{" "}
                {group.status === "OPEN" && !group.isExpired
                  ? `Invite open until ${new Date(group.expiresAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
                  : "Invite closed"}
              </p>
            </div>
            <div className={styles.actions}>
              <button
                type="button"
                onClick={openMembers}
                className={`${styles.button} ${styles.membersButton}`}
                aria-describedby={memberUpdates.length ? "group-member-updates" : undefined}
              >
                Members ({group.participants.length})
                {memberUpdates.length > 0 && (
                  <span
                    aria-hidden="true"
                    data-testid="member-notification-dot"
                    className={styles.memberDot}
                  />
                )}
              </button>
              <button type="button" onClick={() => setCartOpen(true)} className={styles.primary}>
                Group cart ({group.totalQuantity}) · ₹{group.totalInr}
              </button>
            </div>
          </div>

          {memberUpdates.length > 0 && (
            <div role="status" className={`${styles.notice} ${styles.memberNotice}`}>
              <p id="group-member-updates">{memberUpdateText}</p>
              <button type="button" onClick={openMembers} className={styles.button}>
                View members
              </button>
            </div>
          )}

          <div className={styles.actions}>
            {group.status === "OPEN" && !group.isExpired ? (
              <button type="button" onClick={handleCopyInviteLink} className={styles.button}>
                {copied ? "Copied!" : "Copy Invite Link"}
              </button>
            ) : (
              <span data-testid="group-invite-closed-pill" className={styles.subtitle}>
                Invite closed (
                {group.isExpired && group.status === "OPEN" ? "EXPIRED" : group.status})
              </span>
            )}
            <button
              type="button"
              disabled={refreshing}
              onClick={handleRefresh}
              className={styles.button}
            >
              {refreshing ? "Refreshing…" : "Refresh"}
            </button>
            {group.placedOrderId && (
              <Link
                href={`/orders/${encodeURIComponent(group.placedOrderId)}`}
                className={styles.button}
              >
                Track live order →
              </Link>
            )}
          </div>

          {group.myApprovalStatus === "PENDING" && (
            <p role="status" className={styles.notice}>
              Waiting for host approval before you can add dishes.
            </p>
          )}

          <div className={styles.hero}>
            <div className={styles.heroImage}>
              <Image
                src={restaurantImage(group.restaurant.id)}
                alt=""
                fill
                sizes="(max-width: 600px) 90vw, 260px"
              />
            </div>
            <div className={styles.heroContent}>
              <p>
                {group.restaurant.cuisine} · {group.restaurant.city}
              </p>
              <h2>{group.restaurant.name}</h2>
              <p>{group.restaurant.isOpen ? "Open for your group" : "Restaurant closed"}</p>
              {group.isHost && group.status === "OPEN" && !group.isExpired && (
                <button
                  type="button"
                  className={styles.button}
                  aria-expanded={pickerOpen}
                  onClick={() => {
                    if (!pickerOpen) setPickerLoading(true);
                    setPickerOpen((value) => !value);
                  }}
                >
                  {pickerOpen ? "Keep this restaurant" : "Change restaurant"}
                </button>
              )}
            </div>
          </div>

          {group.isHost && group.status === "OPEN" && !group.isExpired && pickerOpen && (
            <section data-testid="group-restaurant-picker" className={styles.picker}>
              <div className={styles.filters}>
                <select
                  aria-label="Select city for group restaurants"
                  value={pickerCity}
                  onChange={(event) => {
                    setPickerLoading(true);
                    setPickerCity(event.target.value);
                  }}
                >
                  <option value="ALL">All cities</option>
                  {CITIES.map((city) => (
                    <option key={city} value={city}>
                      {city}
                    </option>
                  ))}
                </select>
                <input
                  type="search"
                  value={pickerSearch}
                  onChange={(event) => setPickerSearch(event.target.value)}
                  placeholder="Search restaurants or cuisine"
                  aria-label="Search group restaurants"
                />
              </div>
              {pendingSwitchRestaurant && (
                <div role="alert" className={styles.notice}>
                  <p>
                    Switch to <strong>{pendingSwitchRestaurant.name}</strong> and clear{" "}
                    {group.totalQuantity} items from the group cart?
                  </p>
                  <div className={styles.actions}>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setPendingSwitchRestaurant(null)}
                      className={styles.button}
                    >
                      Keep current restaurant
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void commitSwitchRestaurant(pendingSwitchRestaurant, true)}
                      className={styles.primary}
                    >
                      Switch &amp; Clear Cart
                    </button>
                  </div>
                </div>
              )}
              {pickerLoading ? (
                <p className={styles.notice}>Finding open restaurants…</p>
              ) : filteredPickerRestaurants.length ? (
                <RestaurantCarousel
                  restaurants={filteredPickerRestaurants}
                  heading="Choose a restaurant"
                  selectedRestaurantId={group.restaurant.id}
                  onSelectRestaurant={handleSelectRestaurantClick}
                  busy={busy}
                />
              ) : (
                <p className={styles.notice}>
                  No matching open restaurants. Try another city or search.
                </p>
              )}
            </section>
          )}

          {group.status === "OPEN" && !group.isExpired && group.myApprovalStatus === "APPROVED" && (
            <section aria-label="Group menu">
              <div className={styles.menuToolbar}>
                <div>
                  <h2>Choose your dishes</h2>
                  <p className={styles.subtitle}>Everyone adds their own favourites.</p>
                </div>
                <input
                  type="search"
                  className={styles.menuSearch}
                  value={menuSearch}
                  onChange={(event) => setMenuSearch(event.target.value)}
                  placeholder="Search this menu"
                  aria-label="Search group menu"
                />
              </div>
              {menuLoading ? (
                <p className={styles.notice}>Loading menu…</p>
              ) : visibleDishes.length ? (
                <ul className={styles.menuList}>
                  {visibleDishes.map((dish) => (
                    <li key={dish.id} className={styles.dish}>
                      <div>
                        <h3>{dish.name}</h3>
                        <p>
                          {dish.vegType === "nonveg"
                            ? "Non-veg"
                            : dish.vegType === "egg"
                              ? "Egg"
                              : "Veg"}
                          {dish.jainFriendly ? " · Jain" : ""} · Spice {dish.spiceLevel}/5
                        </p>
                        <strong>₹{dish.priceInr}</strong>
                      </div>
                      <button
                        type="button"
                        className={styles.button}
                        disabled={busy || !dish.safeForUser || !group.restaurant.isOpen}
                        onClick={() => handleAddDish(dish.id)}
                      >
                        {dish.safeForUser ? "+ Add" : "Restricted"}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className={styles.notice}>
                  <p>{menuSearch ? "No dishes match that search." : "No menu to show yet."}</p>
                  {menuSearch && (
                    <button
                      type="button"
                      className={styles.button}
                      onClick={() => setMenuSearch("")}
                    >
                      Clear menu search
                    </button>
                  )}
                </div>
              )}
            </section>
          )}

          {membersOpen && (
            <ChatDrawer label="Group members" title="Your people" onClose={closeMembers}>
              <div className={styles.drawer}>
                {feedbackPanel}
                <ul className={styles.drawerList}>
                  {group.participants.map((participant) => (
                    <li key={participant.userId}>
                      <div>
                        <strong>{participant.name}</strong>
                        <small>
                          {participant.role === "HOST"
                            ? "Host"
                            : participant.approvalStatus === "APPROVED"
                              ? "Ready to order"
                              : participant.approvalStatus === "PENDING"
                                ? "Awaiting approval"
                                : "Not approved"}
                        </small>
                      </div>
                      {group.isHost &&
                        group.status === "OPEN" &&
                        !group.isExpired &&
                        participant.role !== "HOST" && (
                          <div className={styles.actions}>
                            {participant.approvalStatus !== "APPROVED" && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleApproval(participant.userId, "APPROVED")}
                                className={styles.button}
                              >
                                Approve
                              </button>
                            )}
                            {participant.approvalStatus !== "REJECTED" && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleApproval(participant.userId, "REJECTED")}
                                className={styles.button}
                              >
                                Reject
                              </button>
                            )}
                          </div>
                        )}
                    </li>
                  ))}
                </ul>
              </div>
            </ChatDrawer>
          )}

          {cartOpen && (
            <ChatDrawer
              label="Group cart"
              title={preview ? "Review your group order" : "Group cart"}
              onClose={() => setCartOpen(false)}
            >
              <div className={styles.drawer}>
                {feedbackPanel}
                {preview ? (
                  <div data-testid="group-confirmation-card" className={styles.confirmation}>
                    <h3>{preview.restaurant.name}</h3>
                    <p className={styles.disclaimer}>Deliver to: {preview.deliveryAddress}</p>
                    <ul className={styles.drawerList}>
                      {preview.items.map((item) => (
                        <li key={item.dishId}>
                          <strong>
                            {item.quantity}x {item.name}
                          </strong>
                          <span>₹{item.lineTotalInr}</span>
                        </li>
                      ))}
                    </ul>
                    <div className={styles.total}>
                      <span>Total</span>
                      <span>₹{preview.totalInr}</span>
                    </div>
                    <p className={styles.disclaimer}>Arrives in about {preview.etaMinutes} min</p>
                    <p className={styles.disclaimer}>{preview.crossContaminationDisclaimer}</p>
                    {preview.requiresDefaultBudgetConfirmation && (
                      <label>
                        <input
                          type="checkbox"
                          checked={budgetChecked}
                          onChange={(event) => setBudgetChecked(event.target.checked)}
                        />
                        <span>
                          Exceeds host default budget (₹{preview.defaultBudgetInr}). I intentionally
                          approve this total.
                        </span>
                      </label>
                    )}
                    {preview.requiresHighValueConfirmation && (
                      <label>
                        <input
                          type="checkbox"
                          data-testid="group-high-value-checkbox"
                          checked={highValueChecked}
                          onChange={(event) => setHighValueChecked(event.target.checked)}
                        />
                        <span>
                          Total exceeds ₹2,000. I explicitly confirm placing this high-value group
                          order.
                        </span>
                      </label>
                    )}
                    <div className={styles.actions}>
                      <button
                        type="button"
                        className={styles.button}
                        disabled={busy}
                        onClick={() => setPreview(null)}
                      >
                        Back to group cart
                      </button>
                      <button
                        type="button"
                        className={styles.primary}
                        disabled={busy || !canConfirmPlace}
                        onClick={handlePlaceGroupOrder}
                      >
                        {busy ? "Placing…" : `Place group order · ₹${preview.totalInr}`}
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <h3>{group.restaurant.name}</h3>
                    {group.items.length === 0 ? (
                      <p className={styles.notice}>A shared meal starts with the first dish.</p>
                    ) : (
                      <ul className={styles.drawerList}>
                        {group.items.map((item) => (
                          <li key={item.id}>
                            <div>
                              <strong>
                                {item.quantity}x {item.name}
                              </strong>
                              <small>Added by {item.participantName}</small>
                            </div>
                            <div className={styles.lineTotal}>
                              <strong>₹{item.lineTotalInr}</strong>
                              {item.canRemove && group.status === "OPEN" && !group.isExpired && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleRemoveItem(item)}
                                  className={styles.remove}
                                >
                                  Remove
                                </button>
                              )}
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className={styles.total}>
                      <span>Total</span>
                      <span>₹{group.totalInr}</span>
                    </div>
                    {group.etaMinutes !== null && (
                      <p className={styles.disclaimer}>Arrives in about {group.etaMinutes} min</p>
                    )}
                    <p className={styles.disclaimer}>{group.crossContaminationDisclaimer}</p>
                    {group.isHost &&
                      group.status === "OPEN" &&
                      !group.isExpired &&
                      group.items.length > 0 && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handlePreview}
                          className={styles.primary}
                        >
                          {busy ? "Checking order…" : "Review group order"}
                        </button>
                      )}
                    {!group.isHost && group.status === "OPEN" && (
                      <p className={styles.disclaimer}>
                        The host reviews and places the group order.
                      </p>
                    )}
                  </>
                )}
              </div>
            </ChatDrawer>
          )}
        </>
      )}
    </section>
  );
}

export default function GroupOrderDetailPage() {
  return (
    <Suspense
      fallback={
        <div className={panelStyles.page}>
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-8 text-sm text-[var(--ink-muted)]">
            Loading group order…
          </div>
        </div>
      }
    >
      <GroupOrderDetailContent />
    </Suspense>
  );
}
