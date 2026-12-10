import Link from "next/link";
import type { ReactNode, Ref } from "react";
import { stationPrimary } from "./station-controls";
import { showQuantities, StockProductLabel, type StockLine } from "./station-quantity";
import styles from "./station-frame.module.css";

export function StationReviewLines({ lines, emphasizeVariant = false }: { lines: StockLine[]; emphasizeVariant?: boolean }) {
  return <ul className="divide-y divide-border">
    {lines.map((line) => <li key={line.product.id} className="flex items-start justify-between gap-3 py-3">
      <StockProductLabel product={line.product} emphasizeVariant={emphasizeVariant} />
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

export function StationReceipt({ heading, title, reference, children, home, onHome, next }: {
  heading?: Ref<HTMLHeadingElement>; title: string; reference: string; children?: ReactNode;
  home: string; onHome?: () => void; next?: ReactNode;
}) {
  return <section className={styles.receipt + " mx-auto max-w-xl space-y-4 rounded-2xl border border-border bg-card p-5 sm:p-6"}>
    <header className="hq-soft-panel rounded-xl border p-4">
      <h2 ref={heading} tabIndex={-1} className="text-xl font-semibold"><span aria-hidden="true">✓ </span>{title}</h2>
      <p className="mt-1 text-sm">Reference <span className="font-mono font-semibold">{reference.slice(0, 8).toUpperCase()}</span></p>
    </header>
    {children}
    <div className="flex flex-wrap justify-end gap-2">
      {next}
      {onHome ? <button type="button" className={stationPrimary} onClick={onHome}>Back to Home</button> :
        <Link className={stationPrimary + " inline-flex items-center"} href={home}>Back to Home</Link>}
    </div>
  </section>;
}
