"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode, type Ref } from "react";
import { stationPrimary, stationSecondary } from "./station-controls";
import { productUnits, showQuantities, StockProductLabel, type StockLine } from "./station-quantity";
import { countingTotal, netWeightLabel, quantityParts } from "./quantity-format";
import styles from "./station-frame.module.css";

export function StationReviewLines({ lines, emphasizeVariant = false, columns = false }: {
  lines: StockLine[]; emphasizeVariant?: boolean; columns?: boolean;
}) {
  return <>
    {columns && <div className={styles.reviewColumns + " border-y border-border py-2 text-sm font-semibold"} aria-hidden="true">
      <span>Item</span><span className="text-right">Quantity</span>
    </div>}
    <ul className="divide-y divide-border">
      {lines.map((line) => {
        const weight = columns ? netWeightLabel(line) : null;
        return <li key={line.product.id} className={
          (columns ? styles.reviewColumns : "flex items-start justify-between gap-3") + " py-3"
        }>
          <StockProductLabel product={line.product} emphasizeVariant={emphasizeVariant} compactReceipt={columns} />
          {columns ? <strong className="grid gap-1 break-words text-right text-lg tabular-nums">
            {quantityParts(line).map((part, index) => <span key={index}>{part}</span>)}
            {line.unweighedBoxes !== undefined && <small>From unweighed stock · {line.unweighedBoxes}</small>}
            {weight ? <span>{weight} net</span> : countingTotal(line) && <span>{countingTotal(line)} total</span>}
          </strong> : <strong className="max-w-[48%] shrink-0 text-right text-lg tabular-nums">{showQuantities(line)}</strong>}
        </li>;
      })}
    </ul>
  </>;
}

export function StationReleaseLines({ lines }: { lines: StockLine[] }) {
  return <div>
    <table className="release-items w-full table-fixed text-left text-sm">
      <thead>
        <tr className="border-b border-border">
          <th scope="col" className="w-[20%] py-1 pr-2 text-right">Qty</th>
          <th scope="col" className="w-[23%] py-1 pr-2">UOM</th>
          <th scope="col" className="py-1">Item Description</th>
        </tr>
      </thead>
      {lines.map((line) => {
        const { product, entries } = line;
        const weight = netWeightLabel(line);
        const units = productUnits(product).filter((unit) => entries[unit.code]);
        return <tbody key={product.id} className="border-b border-border align-top">
          {units.map((unit, index) => <tr key={unit.code}>
            <td className="py-1 pr-2 text-right font-semibold tabular-nums [overflow-wrap:anywhere]">{entries[unit.code]}</td>
            <td className="py-1 pr-2 [overflow-wrap:anywhere]">{unit.label}</td>
            {index === 0 && <td rowSpan={units.length} className="py-1 [overflow-wrap:anywhere]">
              <StockProductLabel product={product} compactReceipt />
              {weight ? <span className="block">{weight} net</span> : countingTotal(line) && <span className="block">{countingTotal(line)} total</span>}
            </td>}
          </tr>)}
        </tbody>;
      })}
    </table>
    <p className="mt-2 font-semibold">Total items: {lines.length}</p>
  </div>;
}

export function StationReviewHeading({ heading, title, context }: {
  heading?: Ref<HTMLHeadingElement>; title: string; context: ReactNode;
}) {
  return <div className="hq-soft-panel space-y-2 rounded-xl border p-4">
    <h2 ref={heading} tabIndex={-1} className="text-xl font-semibold">{title}</h2>
    <div className="text-sm font-medium">{context}</div>
  </div>;
}

export function StationReceipt({ heading, title, reference, children, home, onHome, next, releaseDetails, reprint = false }: {
  heading?: Ref<HTMLHeadingElement>; title: string; reference: string; children?: ReactNode;
  home: string; onHome?: () => void; next?: ReactNode; reprint?: boolean;
  releaseDetails?: { route: string; releasedAt: string; careOf: string | null };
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
        if (releaseDetails && !reprint) leave();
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
          {releaseDetails.careOf && <p className="[overflow-wrap:anywhere]"><strong>Care of:</strong> {releaseDetails.careOf}</p>}
          <p><time dateTime={releaseDetails.releasedAt}>{releaseTime.format(new Date(releaseDetails.releasedAt))}</time></p>
        </>}
        <p className="mt-1 text-sm">Reference <span className="font-mono font-semibold">{reference.slice(0, 8).toUpperCase()}</span></p>
      </header>
      {children}
    </div>
    {printError && <p role="alert" className="text-sm">{printError}</p>}
    {releaseDetails && !reprint && <p className="font-semibold">Print receipt?</p>}
    <div className="flex flex-wrap justify-end gap-2">
      <button type="button" className={releaseDetails ? stationPrimary : stationSecondary} onClick={print} disabled={printPending}>Print receipt</button>
      {next}
      {reprint ? <button type="button" className={stationSecondary} onClick={leave}>Done</button> : releaseDetails ? <button type="button" className={stationSecondary} onClick={leave}>Skip printing</button> : onHome ? <button type="button" className={stationPrimary} onClick={onHome}>Back to Home</button> :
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
      body { color: #000; width: 48mm; max-width: 100%; margin: 0 auto; font: 11px/1.35 Arial, sans-serif; overflow-wrap: anywhere; }
      h2 { margin: 0 0 4px; font-size: 14px; }
      p { margin: 2px 0; }
      header > p:first-of-type strong { font-size: 13px; }
      header { border-bottom: 1px dashed #000; padding-bottom: 5px; margin-bottom: 5px; }
      ul { margin: 4px 0; padding: 0; list-style: none; }
      li { padding: 4px 0; border-bottom: 1px dotted #000; break-inside: avoid; }
      li strong { display: block; }
      [aria-hidden="true"] { display: none; }
      .release-items { width: 100%; table-layout: fixed; border-collapse: collapse; margin-bottom: 4px; }
      .release-items thead { border-bottom: 1px solid #000; }
      .release-items tbody { border-bottom: 1px dotted #000; page-break-inside: avoid; break-inside: avoid; }
      .release-items th, .release-items td { text-align: left; vertical-align: top; padding: 2px 3px 2px 0; }
      .release-items th { font-size: 10px; text-transform: uppercase; }
      .release-items th:first-child, .release-items td:first-child { width: 20%; text-align: right; font-weight: bold; }
      .release-items th:nth-child(2) { width: 23%; }
      .release-tear { margin-top: 15mm; height: 1px; page-break-inside: avoid; break-inside: avoid; }
      .release-tear::after { content: ""; display: block; width: 18mm; margin: auto; border-top: 1px dashed #000; }
    </style></head><body></body></html>`);
    target.close();
    target.body.append(content.cloneNode(true));
    if (release) {
      // Print ink after the gap so it is part of the receipt content.
      const guide = target.createElement("div");
      guide.className = "release-tear";
      target.body.append(guide);
    }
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
