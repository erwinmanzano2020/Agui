"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import type { OperationsMovementLine } from "@/lib/db.types";
import type { PickerProduct } from "../types";
import { DualLabel } from "../dual-label";
import { movementLines } from "../dual-units";
import { ReprintDispatch } from "../reprint-dispatch";
import { movementKinds, type Column } from "./stock-report";
import css from "./stocks.module.css";

export function StockPanel({ title, subtitle, close, children, wide = false }: {
  title: string; subtitle?: string; close: () => void; children: ReactNode; wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} aria-label={title} className={css.drawer} data-wide={wide}
    onCancel={e => { if (e.target === ref.current) { e.preventDefault(); close(); } }}
    onClick={e => { if (e.target === ref.current && e.clientX < e.currentTarget.getBoundingClientRect().left) close(); }}>
    <header><div><h2>{title}</h2><small>{subtitle}</small></div><button type="button" aria-label="Close panel" onClick={close}>×</button></header>
    <div>{children}</div>
  </dialog>;
}

const timestamp = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });

export function MovementPanel({ slug, branch, name, catalog, column, lines, close }: {
  slug: string; branch: string; name: string; catalog: Map<string, PickerProduct>; column: Column;
  lines: OperationsMovementLine[]; close: () => void;
}) {
  const [showRecords, setShowRecords] = useState(false);
  const [search, setSearch] = useState("");
  const transactions = new Map<string, OperationsMovementLine[]>();
  for (const line of lines) {
    const group = transactions.get(line.reference) ?? [];
    group.push(line);
    transactions.set(line.reference, group);
  }
  const records = [...transactions].filter(([reference, entries]) =>
    !showRecords || [reference, ...entries.flatMap(e => [e.label, e.context, e.item.name])]
      .join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  return <StockPanel title={showRecords ? "Matching transactions" : name} subtitle={`${showRecords ? name + " · " : ""}${branch} · ${movementKinds[column.kind]} · ${column.period.caption}`}
    close={close} wide={showRecords}>
    <div className={css.total}>{transactions.size} {transactions.size === 1 ? "transaction" : "transactions"}
      <DualLabel lines={movementLines(lines, catalog)} /></div>
    {showRecords ? <div className={css.recordSearch}>
      <button className={css.link} onClick={()=>setShowRecords(false)}>← Back to movements</button>
      <input type="search" placeholder="Product, reference or destination" aria-label="Search matching transactions"
        value={search} onChange={e=>setSearch(e.target.value)} />
      <small role="status">{records.length} of {transactions.size} transactions</small>
    </div> : <button className={css.primary} onClick={()=>setShowRecords(true)}>View matching transactions →</button>}
    {records.map(([reference, entries]) => {
      const first = entries[0];
      const query = new URLSearchParams({ branch, movement: reference, kind:column.kind });
      return <article key={reference}>
        <small>{timestamp.format(new Date(first.at))} · {reference.slice(0, 8).toUpperCase()}</small>
        <h3>{first.label}</h3>
        {first.context && column.kind !== "send" && <small>{first.context}</small>}
        {entries.map((line,i) => <div key={i} className={css.pair}>
          <span>{line.item.name}</span><DualLabel lines={movementLines([line], catalog)} />
        </div>)}
        <div className="flex flex-wrap items-center gap-3">
          {column.kind === "send" && <ReprintDispatch slug={slug} releaseId={reference} />}
          {["send", "return", "count", "receive"].includes(column.kind) &&
            <Link target="_blank" rel="noopener" title="Open in a new tab" className={css.link} href={`/company/${slug}/operations/inventory?${query}`}>Transaction details ↗</Link>}
        </div>
      </article>;
    })}
  </StockPanel>;
}
