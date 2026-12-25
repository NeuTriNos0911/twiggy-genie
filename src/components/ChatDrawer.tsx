"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

export function ChatDrawer({
  label,
  title,
  children,
  onClose,
}: {
  label: string;
  title: string;
  children: ReactNode;
  onClose: () => void;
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
      className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-sm overflow-y-auto overscroll-contain border-0 bg-[#FAF6EE] p-4 text-[#191614] shadow-xl backdrop:bg-black/40"
    >
      <div className="mb-3 flex items-center justify-end gap-3">
        <h2 id={titleId} className="sr-only">
          {title}
        </h2>
        <button type="button" onClick={onClose} className="button-secondary">
          Close
        </button>
      </div>
      {children}
    </dialog>
  );
}
