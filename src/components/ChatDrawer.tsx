"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

export function ChatDrawer({
  label,
  title,
  children,
  onClose,
  side = "right",
  closeLabel = "Close",
}: {
  label: string;
  title: string;
  children: ReactNode;
  onClose: () => void;
  side?: "left" | "right" | "center";
  closeLabel?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    dialog?.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      dialog?.close();
      document.body.style.overflow = previousOverflow;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label={label}
      aria-modal="true"
      aria-describedby={titleId}
      onCancel={onClose}
      onClick={(event) => {
        const bounds = event.currentTarget.getBoundingClientRect();
        if (
          event.target === event.currentTarget &&
          (event.clientX < bounds.left ||
            event.clientX > bounds.right ||
            event.clientY < bounds.top ||
            event.clientY > bounds.bottom)
        )
          onClose();
      }}
      className={`fixed overflow-hidden border-0 p-4 text-[var(--ink)] shadow-xl backdrop:bg-black/30 ${side === "center" ? "inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl rounded-2xl bg-[var(--canvas)]" : `inset-y-0 m-0 h-dvh max-h-none w-full max-w-sm ${side === "left" ? "right-auto left-0 bg-[var(--rail)]" : "right-0 left-auto bg-[var(--canvas)]"}`}`}
    >
      <div
        className={`flex min-h-0 flex-col ${side === "center" ? "max-h-[calc(100dvh-4rem)]" : "h-full"}`}
      >
        <div className="mb-3 flex shrink-0 items-center justify-end gap-3">
          <h2 id={titleId} className="sr-only">
            {title}
          </h2>
          <button type="button" onClick={onClose} className="button-secondary">
            {closeLabel}
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
      </div>
    </dialog>
  );
}
