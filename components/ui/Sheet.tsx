"use client";

import { useEffect, useRef } from "react";
import { X } from "@phosphor-icons/react";

/**
 * Something laid over the screen: from the bottom on a phone, centred on a desktop.
 *
 * A real `<dialog>`, so the browser keeps the focus inside, closes it on Escape, and on
 * Android closes it with the back gesture.
 */
export function Sheet({
  title,
  onClose,
  children,
  footer,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const ref = useModal(onClose);
  return (
    <dialog ref={ref} className="sheet" aria-label={title} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="flex items-center justify-between gap-3 pt-3 pr-3 pb-1 pl-5">
        <h2 className="title">{title}</h2>
        <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
          <X size={20} weight="bold" aria-hidden />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-2 pb-5">{children}</div>
      {footer && (
        <div className="border-t border-line px-5 pt-3 pb-[calc(12px+var(--safe))]">{footer}</div>
      )}
    </dialog>
  );
}

/** The whole screen, for looking closely at something or changing it. */
export function FullScreen({
  label,
  onClose,
  children,
}: {
  label: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const ref = useModal(onClose);
  return (
    <dialog ref={ref} className="full" aria-label={label}>
      {children}
    </dialog>
  );
}

function useModal(onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const opener = document.activeElement;
    const cancel = (event: Event): void => {
      event.preventDefault();
      close.current();
    };
    dialog.addEventListener("cancel", cancel);
    if (!dialog.open) dialog.showModal();
    document.documentElement.style.overflow = "hidden";
    return () => {
      dialog.removeEventListener("cancel", cancel);
      dialog.close();
      document.documentElement.style.overflow = "";
      if (opener instanceof HTMLElement) opener.focus({ preventScroll: true });
    };
  }, []);
  return ref;
}
