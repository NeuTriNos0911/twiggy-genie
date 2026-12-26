"use client";

import { useState } from "react";
import styles from "./OrderConfirmationCard.module.css";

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
      className={styles.card}
    >
      <div className={styles.header}>
        <div className={styles.restaurant}>
          <p className={styles.label}>Review your order</p>
          <h3>{preview.restaurant.name}</h3>
        </div>
        <div className={styles.timing}>
          <span>ETA {preview.etaMinutes} min</span>
          <time dateTime={preview.expiresAt}>
            Until{" "}
            {new Date(preview.expiresAt).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </time>
        </div>
      </div>
      <p className={styles.address}>Deliver to: {preview.deliveryAddress}</p>

      <ul className={styles.items}>
        {preview.items.map((item) => (
          <li key={item.dishId}>
            <span>
              {item.quantity}x {item.name}{" "}
            </span>
            <strong>₹{item.lineTotalInr}</strong>
          </li>
        ))}
      </ul>

      <div className={styles.total}>
        <span>Total to pay</span>
        <span>₹{preview.totalInr}</span>
      </div>

      {preview.warning && (
        <div className="rounded-xl border border-[var(--warning-border)] bg-[var(--warning-surface)] px-3 py-3 text-sm text-[var(--warning-ink)]">
          {preview.warning}
        </div>
      )}

      {needsBudget && (
        <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-[var(--warning-border)] bg-[var(--warning-surface)] p-3 text-sm text-[var(--warning-ink)]">
          <input
            type="checkbox"
            checked={budgetAcked}
            onChange={(e) => setBudgetAcked(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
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
          className="flex cursor-pointer items-start gap-2 rounded-xl border border-[var(--warning-border)] bg-[var(--warning-surface)] p-3 text-sm font-medium text-[var(--warning-ink)]"
        >
          <input
            type="checkbox"
            checked={highValueAcked}
            onChange={(e) => setHighValueAcked(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
          />
          <span>
            High-value verification (&gt; ₹2,000): I explicitly confirm placing this ₹
            {preview.totalInr} order.
          </span>
        </label>
      )}

      <p className={styles.disclaimer}>{preview.crossContaminationDisclaimer}</p>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[var(--error-border)] bg-[var(--error-surface)] px-3 py-3 text-sm text-[var(--error-ink)]"
        >
          {error}
        </div>
      )}

      <div className={styles.actions}>
        <button
          type="button"
          disabled={!canConfirm || submitting}
          onClick={handleConfirmAndPlace}
          className="button-confirm"
        >
          {submitting ? "Placing order..." : `Place order · ₹${preview.totalInr}`}
        </button>
        <button type="button" disabled={submitting} onClick={onCancel} className="button-secondary">
          Back to cart
        </button>
      </div>
    </div>
  );
}
