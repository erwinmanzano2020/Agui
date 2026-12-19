"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

export { stationControl, stationPrimary, stationSecondary } from "./station-controls";

export function StationDialog({ title, subtitle, children, onDismiss, wide = false, quantity = false, anchorKeypad = false, dispatchSetup = false }: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  onDismiss?: () => void;
  wide?: boolean;
  quantity?: boolean;
  anchorKeypad?: boolean;
  dispatchSetup?: boolean;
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
    className={"fixed inset-0 m-auto h-dvh max-h-dvh w-full max-w-none overflow-y-auto bg-card p-5 text-[color:hsl(var(--fg-hsl))] backdrop:bg-black/45 sm:h-fit sm:w-[calc(100%-2rem)] sm:rounded-2xl sm:border sm:border-border sm:shadow-xl " +
      (quantity ? "hq-quantity-dialog" + (anchorKeypad ? " hq-quantity-dialog--anchored" : "") :
        "sm:max-h-[90dvh] sm:p-6 " + (wide || dispatchSetup ? "sm:[max-width:52rem]" : "sm:[max-width:42rem]"))}>
    <header className={quantity ? "hq-quantity-title" : "mb-5 flex items-start justify-between gap-3"}>
      <div className="min-w-0">
        <h2 id={titleId} className={"wrap-anywhere font-semibold " + (dispatchSetup ? "text-2xl" : "text-xl")}>{title}</h2>
        {subtitle && <p className="wrap-anywhere text-sm font-medium">{subtitle}</p>}
      </div>
      {onDismiss && <button type="button" aria-label="Close" className="min-h-11 min-w-11 rounded-lg border border-border text-xl" onClick={onDismiss}>×</button>}
    </header>
    {children}
  </dialog>;
}
