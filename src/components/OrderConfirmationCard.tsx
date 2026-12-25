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
      className="flex flex-col gap-4 rounded-2xl border border-[#E7DEC9] bg-white p-5"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium text-[#157347]">Review your order</p>
          <h3 className="font-display mt-1 text-2xl font-semibold text-[#1C1917]">
            {preview.restaurant.name}
          </h3>
        </div>
        <span className="shrink-0 text-sm text-[#5A534C]">ETA {preview.etaMinutes} min</span>
      </div>

      <div className="rounded-xl bg-[#FAF6EE] p-3 text-sm leading-6 text-[#5A534C]">
        <div>
          <span className="font-semibold">Deliver to:</span> {preview.deliveryAddress}
        </div>
        <p className="mt-1 text-[13px]">
          Review valid until{" "}
          {new Date(preview.expiresAt).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </p>
      </div>

      <ul className="divide-y divide-[#E7DEC9] text-sm">
        {preview.items.map((item) => (
          <li key={item.dishId} className="flex items-start justify-between gap-3 py-3">
            <span className="min-w-0 break-words text-[#191614]">
              {item.quantity}x {item.name}{" "}
            </span>
            <span className="shrink-0 font-semibold text-[#191614] tabular-nums">
              ₹{item.lineTotalInr}
            </span>
          </li>
        ))}
      </ul>

      <div className="flex items-center justify-between border-t border-[#E6DCCB] pt-4 text-xl font-semibold text-[#1C1917]">
        <span>Total to pay</span>
        <span>₹{preview.totalInr}</span>
      </div>

      {preview.warning && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-3 text-sm text-amber-900">
          {preview.warning}
        </div>
      )}

      {needsBudget && (
        <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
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
          className="flex cursor-pointer items-start gap-2 rounded-xl border border-orange-300 bg-orange-50 p-3 text-sm font-medium text-orange-950"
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

      <p className="text-[13px] leading-5 text-[#5A534C]">{preview.crossContaminationDisclaimer}</p>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-3 py-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      <div className="flex flex-wrap gap-2 pt-1">
        <button
          type="button"
          disabled={!canConfirm || submitting}
          onClick={handleConfirmAndPlace}
          className="button-confirm w-full"
        >
          {submitting ? "Placing order..." : `Place order · ₹${preview.totalInr}`}
        </button>
        <button
          type="button"
          disabled={submitting}
          onClick={onCancel}
          className="button-secondary w-full"
        >
          Back to cart
        </button>
      </div>
    </div>
  );
}
