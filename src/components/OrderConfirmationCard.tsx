"use client";

import { useState } from "react";

export interface OrderPreviewSnapshot {
  confirmationId: string;
  expiresAt: string;
  restaurant: {
    id: string;
    name: string;
    city: string;
    isOpen: boolean;
  };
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
  requiresDefaultBudgetConfirmation: boolean;
  requiresHighValueConfirmation: boolean;
  crossContaminationDisclaimer: string;
  warning?: string;
}

interface OrderConfirmationCardProps {
  preview: OrderPreviewSnapshot;
  onSuccess: (orderId: string) => void;
  onCancel: () => void;
}

export function OrderConfirmationCard({
  preview,
  onSuccess,
  onCancel,
}: OrderConfirmationCardProps) {
  const [highValueAcked, setHighValueAcked] = useState(false);
  const [budgetAcked, setBudgetAcked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const needsHighValue = preview.requiresHighValueConfirmation;
  const needsBudget = preview.requiresDefaultBudgetConfirmation;
  const canConfirm = (!needsHighValue || highValueAcked) && (!needsBudget || budgetAcked);

  async function handleConfirmAndPlace() {
    if (!canConfirm || submitting) return;
    setError(null);
    setSubmitting(true);

    try {
      if (needsHighValue || needsBudget) {
        const ackRes = await fetch(
          `/api/orders/confirmations/${preview.confirmationId}/acknowledge`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...(needsHighValue ? { confirmHighValue: true } : {}),
              ...(needsBudget ? { confirmDefaultBudgetExceeded: true } : {}),
            }),
          },
        );
        if (!ackRes.ok) {
          const ackErr = (await ackRes.json()) as { error?: { message?: string } };
          setError(ackErr.error?.message ?? "Could not record high-value acknowledgement.");
          return;
        }
      }

      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmationId: preview.confirmationId,
          ...(needsHighValue ? { confirmHighValue: true } : {}),
          ...(needsBudget ? { confirmDefaultBudgetExceeded: true } : {}),
        }),
      });
      const json = (await res.json()) as {
        order?: { orderId: string };
        error?: { message?: string };
      };
      if (!res.ok || !json.order?.orderId) {
        setError(json.error?.message ?? "Order confirmation failed. Please review and try again.");
        return;
      }
      onSuccess(json.order.orderId);
    } catch {
      setError("Network error while confirming order.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="region"
      aria-label="Order Confirmation Snapshot"
      data-testid="order-confirmation-card"
      className="flex flex-col gap-3 rounded-2xl border-2 border-[#EA580C]/40 bg-[#FFFDF9] p-4 shadow-sm"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <span className="inline-block rounded-full bg-orange-100 px-2.5 py-0.5 text-[11px] font-semibold text-[#C2410C]">
            Explicit Confirmation Required
          </span>
          <h3 className="mt-1 text-base font-bold text-[#1C1917]">
            {preview.restaurant.name} · {preview.restaurant.city}
          </h3>
        </div>
        <span className="font-mono text-xs text-[#57534E]">ETA {preview.etaMinutes} min</span>
      </div>

      <div className="rounded-xl bg-[#F5EFE3] px-3 py-2 text-xs text-[#44403C]">
        <div>
          <span className="font-semibold">Deliver to:</span> {preview.deliveryAddress}
        </div>
        <div className="mt-0.5 font-mono text-[11px] text-[#78716C]">
          Confirmation ID: {preview.confirmationId.slice(0, 8)}… · Expires{" "}
          {new Date(preview.expiresAt).toLocaleTimeString()}
        </div>
      </div>

      <ul className="divide-y divide-[#E6DCCB] text-xs">
        {preview.items.map((item) => (
          <li key={item.dishId} className="flex items-center justify-between py-1.5">
            <span className="text-[#1C1917]">
              {item.quantity}x {item.name}{" "}
              <span className="font-mono text-[10px] text-[#78716C]">({item.dishId})</span>
            </span>
            <span className="font-mono font-semibold text-[#1C1917]">₹{item.lineTotalInr}</span>
          </li>
        ))}
      </ul>

      <div className="flex items-center justify-between border-t border-[#E6DCCB] pt-2 text-sm font-bold text-[#1C1917]">
        <span>Total Payable</span>
        <span>₹{preview.totalInr}</span>
      </div>

      {preview.warning && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          {preview.warning}
        </div>
      )}

      {needsBudget && (
        <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-950">
          <input
            type="checkbox"
            checked={budgetAcked}
            onChange={(e) => setBudgetAcked(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-[#EA580C]"
          />
          <span>
            I intentionally confirm this order exceeds my saved default budget (₹
            {preview.defaultBudgetInr ?? 0}).
          </span>
        </label>
      )}

      {needsHighValue && (
        <label
          data-testid="high-value-checkbox"
          className="flex cursor-pointer items-start gap-2 rounded-xl border border-orange-300 bg-orange-50 p-2.5 text-xs font-medium text-orange-950"
        >
          <input
            type="checkbox"
            checked={highValueAcked}
            onChange={(e) => setHighValueAcked(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-[#EA580C]"
          />
          <span>
            High-value verification (&gt; ₹2,000): I explicitly confirm placing this ₹
            {preview.totalInr} order.
          </span>
        </label>
      )}

      <p className="text-[11px] leading-4 text-[#78716C]">{preview.crossContaminationDisclaimer}</p>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
          {error}
        </div>
      )}

      <div className="flex flex-wrap gap-2 pt-1">
        <button
          type="button"
          disabled={!canConfirm || submitting}
          onClick={handleConfirmAndPlace}
          className="flex-1 rounded-xl bg-[#15803D] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#166534] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {submitting
            ? "Placing order..."
            : needsHighValue
              ? `Confirm High-Value Order (₹${preview.totalInr})`
              : `Confirm & Place Order (₹${preview.totalInr})`}
        </button>
        <button
          type="button"
          disabled={submitting}
          onClick={onCancel}
          className="rounded-xl border border-[#D6CBB8] bg-white px-3 py-2 text-xs font-semibold text-[#292524] hover:bg-[#F5EFE3]"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
