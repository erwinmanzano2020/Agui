"use client";

import { useActionState, useRef, useState } from "react";
import type { PhysicalCountUnitWorkspace, PhysicalCountWorkspace } from "@/lib/db.types";
import { formatNetKg, formatStockQuantity, formatUnitLabel, parseNetKg } from "../quantity-format";
import { stationControl, stationPrimary, stationSecondary } from "../station-controls";
import { reviewPhysicalCount, submitPhysicalCount } from "./actions";
import styles from "../inventory-workspace.module.css";

const number = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 3 });

export function PhysicalCountForm({ slug, branch, request, products, focusProduct }: {
  slug: string; branch: string; request: string; products: PhysicalCountUnitWorkspace["products"]; focusProduct?: string;
}) {
  const [focusedProduct, setFocusedProduct] = useState(focusProduct);
  const [query, setQuery] = useState("");
  const [counts, setCounts] = useState<Record<string, Record<string, string>>>({});
  const [weights, setWeights] = useState<Record<string, string>>({});
  const firstFields = useRef(new Map<string, HTMLInputElement>());
  const [result, submit, pending] = useActionState(submitPhysicalCount.bind(null, slug, branch, request), {});
  const lines = products.flatMap((product) => {
    const entries = Object.fromEntries(product.units.flatMap((unit) => {
      const amount = counts[product.id]?.[unit.code]?.trim();
      return amount ? [[unit.code, { amount, factor: unit.factor, whole: unit.whole }] as const] : [];
    }));
    const weight = weights[product.id]?.trim();
    return Object.keys(entries).length || weight ? [{
      product: product.id, unit: product.unit, expected: product.expected, entries,
      ...(weight ? { counted_weight_g: parseNetKg(weight) } : {}),
    }] : [];
  });
  const invalid = lines.some(({ entries, counted_weight_g }) => {
    const values = Object.values(entries);
    const scaledTotal = values.reduce((sum, entry) => sum + Math.round(Number(entry.amount) * 1000) * Math.round(entry.factor * 1000), 0);
    return values.length === 0 || counted_weight_g === null ||
      (counted_weight_g !== undefined && (counted_weight_g === 0) !== (scaledTotal === 0)) ||
      scaledTotal >= 1_000_000_000_000_000 || scaledTotal % 1000 !== 0 ||
      values.some(({ amount, whole }) => !/^\d{1,9}(\.\d{1,3})?$/.test(amount) || (whole && !Number.isInteger(Number(amount))));
  });
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = products.filter((product) => (!focusedProduct || product.id === focusedProduct) && words.every((word) => `${product.name} ${product.sku ?? ""}`.toLowerCase().includes(word)));

  return <section className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5" aria-labelledby="count-stock">
    <div>
      <h2 id="count-stock" className="text-lg font-semibold">Count stock</h2>
      <p className="mt-1 text-sm text-muted-foreground">Leave products you didn’t count blank. Enter 0 if none are on hand.</p>
    </div>
    {result.ok ? <div className="space-y-3">
      <p role="status" className="font-medium">{result.message}</p>
      <button type="button" className={stationSecondary} onClick={() => window.location.reload()}>Start another count</button>
    </div> : <form action={submit} className="space-y-4">
      {focusedProduct ? <button type="button" className={stationSecondary} onClick={() => setFocusedProduct(undefined)}>
        Show all products
      </button> : <label className="block text-sm font-semibold">Find a product
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} className={stationControl} placeholder="Product name or SKU" onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          const first = matches.find((product) => !product.mixed);
          if (first) firstFields.current.get(first.id)?.focus();
        }} />
      </label>}
      <input type="hidden" name="lines" value={JSON.stringify(lines)} />
      {matches.length ? <ul className="max-h-[52vh] divide-y divide-border overflow-y-auto pr-2">
        {matches.map((product) => <li key={product.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="min-w-0 flex-1 break-words">
            {product.mixed ? <p className="font-semibold">{product.name}</p> :
              <button type="button" className="text-left font-semibold hover:underline" onClick={() => firstFields.current.get(product.id)?.focus()}>{product.name}</button>}
            <p className="text-sm text-muted-foreground">{product.mixed ? "Stock units need review" : `On hand ${formatStockQuantity(product, product.expected, product.unit)}`}</p>
            {product.tracksWeight && <p className="text-sm text-muted-foreground">
              {product.expectedWeightG == null ? "Weight incomplete" : `On hand ${formatNetKg(product.expectedWeightG)} net`}
            </p>}
          </div>
          {!product.mixed && <div className="flex flex-wrap gap-2" role="group" aria-label={`Count ${product.name}`}>
            {product.units.map((unit, index) => <label key={unit.code} className="w-24 text-sm font-medium">
              {formatUnitLabel(unit.label, 1)}
              <input aria-label={`Counted ${product.name} in ${unit.label}`} className={stationControl}
                ref={index === 0 ? (input) => {
                  if (input) firstFields.current.set(product.id, input);
                  else firstFields.current.delete(product.id);
                } : undefined}
                inputMode={unit.whole ? "numeric" : "decimal"} maxLength={13} value={counts[product.id]?.[unit.code] ?? ""}
                onChange={(event) => {
                  const value = event.target.value;
                  setCounts((current) => ({ ...current, [product.id]: { ...current[product.id], [unit.code]: value } }));
                }} />
            </label>)}
            {product.tracksWeight && <label className="w-36 text-sm font-medium">Counted net kg
              <input aria-label={`Counted net kg for ${product.name}`} className={stationControl}
                inputMode="decimal" maxLength={15} value={weights[product.id] ?? ""} placeholder="Optional"
                onChange={(event) => setWeights((previous) => ({ ...previous, [product.id]: event.target.value }))} />
            </label>}
          </div>}
        </li>)}
      </ul> : <p role="status">No products found.</p>}
      {result.message && <p role="alert" className="text-sm font-medium">{result.message}</p>}
      {invalid && <p role="status" className="text-sm">Check quantity and net kg. Enter a quantity for every measured item and use up to three decimal places.</p>}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
        <p className="text-sm">{lines.length} products counted</p>
        <button className={stationPrimary} disabled={pending || invalid || lines.length < 1 || lines.length > 500}>
          {pending ? "Submitting…" : "Submit for review"}
        </button>
      </div>
    </form>}
  </section>;
}

export function PhysicalCountReview({ slug, entry, expanded }: { expanded?: boolean; slug: string; entry: PhysicalCountWorkspace["pending"][number] }) {
  const [result, review, pending] = useActionState(reviewPhysicalCount.bind(null, slug, entry.id), {});
  const hasWeights = entry.lines.some((line) => line.tracksWeight);
  return <details open={expanded || undefined} className="rounded-lg border border-border p-3">
    <summary className="cursor-pointer py-2 font-medium">
      {entry.countedBy} · {entry.lines.length} products · {entry.id.slice(0, 8).toUpperCase()}
    </summary>
    <div className={styles.countTable}>
    <table className={styles.table}>
      <thead><tr>
        <th scope="col">Product</th><th scope="col">Unit</th><th scope="col">On hand</th>
        <th scope="col">Counted</th><th scope="col">Difference</th>
        {hasWeights && <th scope="col">Net weight</th>}
      </tr></thead>
      <tbody>{entry.lines.map((line, index) => <tr key={index}>
        <td className="font-medium">{line.name}</td>
        <td>{line.unit}</td><td>{number.format(line.expected)}</td><td>{number.format(line.counted)}</td>
        <td>{line.counted > line.expected ? "+" : ""}{number.format(line.counted - line.expected)}</td>
        {hasWeights && <td className="text-sm">{line.tracksWeight && <>
          On hand {line.expectedWeightG == null ? "weight incomplete" : formatNetKg(line.expectedWeightG)}
          {line.countedWeightG == null
            ? (line.counted === line.expected ? " · Weight not measured" : " · Weight will need verification")
            : ` · Counted ${formatNetKg(line.countedWeightG)}`}
          {line.countedWeightG != null && line.expectedWeightG != null &&
            ` · Difference ${line.countedWeightG > line.expectedWeightG ? "+" : ""}${formatNetKg(line.countedWeightG - line.expectedWeightG)}`}
        </>}</td>}
      </tr>)}</tbody>
    </table>
    </div>
    {result.message && <p role={result.ok ? "status" : "alert"} className="mt-2 text-sm">{result.message}</p>}
    {!result.ok && <form action={review} className="mt-3 space-y-3">
      <label className="block text-sm font-semibold">Reason
        <input name="reason" required maxLength={240} className={stationControl} placeholder="Why are you approving or rejecting this count?" />
      </label>
      <div className="flex flex-wrap gap-2">
        <button className={stationSecondary} name="decision" value="reject" disabled={pending}>Reject count</button>
        <button className={stationPrimary} name="decision" value="approve" disabled={pending}>Approve and update stock</button>
      </div>
    </form>}
  </details>;
}
