"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

export { stationControl, stationPrimary, stationSecondary } from "./station-controls";

export function StationDialog({ title, children, onDismiss, wide = false, quantity = false }: {
  title: string;
  children: ReactNode;
  onDismiss?: () => void;
  wide?: boolean;
  quantity?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    dialog?.querySelector<HTMLElement>("[data-dialog-initial-focus]")?.focus({ preventScroll: true });
    return () => dialog?.close();
  }, []);

  return <dialog ref={ref} aria-labelledby={titleId}
    onCancel={(event) => { event.preventDefault(); onDismiss?.(); }}
    className={"fixed inset-0 m-auto h-dvh max-h-dvh w-full max-w-none overflow-y-auto bg-card p-5 text-[color:hsl(var(--fg-hsl))] backdrop:bg-black/55 sm:h-fit sm:max-h-[90dvh] sm:w-[calc(100%-2rem)] sm:rounded-2xl sm:border sm:border-border sm:p-6 " +
      (quantity ? " hq-quantity-dialog sm:[max-width:48rem]" : wide ? "sm:[max-width:52rem]" : "sm:[max-width:42rem]")}>
    <header className={quantity ? "hq-quantity-title" : "mb-5 flex items-start justify-between gap-3"}>
      <h2 id={titleId} className="text-xl font-semibold">{title}</h2>
      {onDismiss && <button type="button" aria-label="Close" className="min-h-11 min-w-11 rounded-lg border border-border text-xl" onClick={onDismiss}>×</button>}
    </header>
    {children}
  </dialog>;
}
