"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode, type Ref } from "react";
import { stationPrimary, stationSecondary } from "./station-controls";
import { showQuantities, StockProductLabel, type StockLine } from "./station-quantity";
import styles from "./station-frame.module.css";

export function StationReviewLines({ lines, emphasizeVariant = false, compactReceipt = false }: { lines: StockLine[]; emphasizeVariant?: boolean; compactReceipt?: boolean }) {
  return <ul className="divide-y divide-border">
    {lines.map((line) => <li key={line.product.id} className="flex items-start justify-between gap-3 py-3">
      <StockProductLabel product={line.product} emphasizeVariant={emphasizeVariant} compactReceipt={compactReceipt} />
      <strong className="max-w-[48%] shrink-0 text-right text-lg tabular-nums">{showQuantities(line)}</strong>
    </li>)}
  </ul>;
}

export function StationReviewHeading({ heading, title, context }: {
  heading?: Ref<HTMLHeadingElement>; title: string; context: ReactNode;
}) {
  return <div className="hq-soft-panel space-y-2 rounded-xl border p-4">
    <h2 ref={heading} tabIndex={-1} className="text-xl font-semibold">{title}</h2>
    <div className="text-sm font-medium">{context}</div>
  </div>;
}

export function StationReceipt({ heading, title, reference, children, home, onHome, next, releaseDetails }: {
  heading?: Ref<HTMLHeadingElement>; title: string; reference: string; children?: ReactNode;
  home: string; onHome?: () => void; next?: ReactNode;
  releaseDetails?: { route: string; releasedAt: string };
}) {
  const router = useRouter();
  const content = useRef<HTMLDivElement>(null);
  const printing = useRef(false);
  const [printPending, setPrintPending] = useState(false);
  const leave = () => onHome ? onHome() : router.push(home);
  const [printError, setPrintError] = useState("");
  function print() {
    if (!content.current || printing.current) return;
    printing.current = true;
    setPrintPending(true);
    const done = () => { printing.current = false; setPrintPending(false); };
    setPrintError("");
    try {
      printThermalReceipt(content.current, !!releaseDetails, () => {
        done();
        if (releaseDetails) leave();
      }, done);
    } catch {
      done();
      setPrintError("Couldn’t open printing. Check that your browser allows printing and try again.");
    }
  }
  return <section className={styles.receipt + " mx-auto max-w-xl space-y-4 rounded-2xl border border-border bg-card p-5 sm:p-6"}>
    <div ref={content} className="space-y-4">
      <header className="hq-soft-panel rounded-xl border p-4">
        <h2 ref={heading} tabIndex={-1} className="text-xl font-semibold"><span aria-hidden="true">✓ </span>{title}</h2>
        {releaseDetails && <>
          <p className="text-lg font-semibold">{releaseDetails.route}</p>
          <p><time dateTime={releaseDetails.releasedAt}>{releaseTime.format(new Date(releaseDetails.releasedAt))}</time></p>
        </>}
        <p className="mt-1 text-sm">Reference <span className="font-mono font-semibold">{reference.slice(0, 8).toUpperCase()}</span></p>
      </header>
      {children}
    </div>
    {printError && <p role="alert" className="text-sm">{printError}</p>}
    {releaseDetails && <p className="font-semibold">Print receipt?</p>}
    <div className="flex flex-wrap justify-end gap-2">
      <button type="button" className={releaseDetails ? stationPrimary : stationSecondary} onClick={print} disabled={printPending}>Print receipt</button>
      {next}
      {releaseDetails ? <button type="button" className={stationSecondary} onClick={leave}>Skip printing</button> : onHome ? <button type="button" className={stationPrimary} onClick={onHome}>Back to Home</button> :
        <Link className={stationPrimary + " inline-flex items-center"} href={home}>Back to Home</Link>}
    </div>
  </section>;
}

const releaseTime = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });

function printThermalReceipt(content: HTMLDivElement, release: boolean, onPrinted: () => void, onTimeout: () => void) {
  const frame = document.createElement("iframe");
  frame.title = "Receipt print preview";
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  Object.assign(frame.style, { position: "fixed", width: "0", height: "0", border: "0", visibility: "hidden" });
  document.body.append(frame);

  const target = frame.contentDocument;
  const printer = frame.contentWindow;
  if (!target || !printer) {
    frame.remove();
    throw new Error("Print preview unavailable");
  }
  try {
    target.open();
    target.write(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Inventory receipt</title><style>
      @page { margin: 2mm; }
      body { color: #000; width: 48mm; max-width: 100%; margin: 0 auto; font: 11px/1.35 Arial, sans-serif; overflow-wrap: anywhere; ${release ? "padding-bottom: 15mm;" : ""} }
      h2 { margin: 0 0 4px; font-size: 14px; }
      p { margin: 2px 0; }
      header > p:first-of-type strong { font-size: 13px; }
      header { border-bottom: 1px dashed #000; padding-bottom: 5px; margin-bottom: 5px; }
      ul { margin: 4px 0; padding: 0; list-style: none; }
      li { padding: 4px 0; border-bottom: 1px dotted #000; break-inside: avoid; }
      li strong { display: block; }
      [aria-hidden="true"] { display: none; }
    </style></head><body></body></html>`);
    target.close();
    target.body.append(content.cloneNode(true));
    const cleanup = window.setTimeout(() => { frame.remove(); onTimeout(); }, 120_000);
    printer.addEventListener("afterprint", () => {
      window.clearTimeout(cleanup);
      frame.remove();
      onPrinted();
    }, { once: true });
    try {
      printer.focus();
      printer.print();
    } catch (error) {
      window.clearTimeout(cleanup);
      throw error;
    }
  } catch (error) {
    frame.remove();
    throw error;
  }
}
