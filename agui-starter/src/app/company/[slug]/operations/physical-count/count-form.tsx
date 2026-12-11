"use client";

import { useActionState, useState } from "react";
import type { PhysicalCountProduct, PhysicalCountWorkspace } from "@/lib/db.types";
import { stationControl, stationPrimary, stationSecondary } from "../station-controls";
import { reviewPhysicalCount, submitPhysicalCount } from "./actions";

const number = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 3 });

export function PhysicalCountForm({ slug, branch, request, products }: {
  slug: string; branch: string; request: string; products: PhysicalCountProduct[];
}) {
  const [query, setQuery] = useState("");
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [result, submit, pending] = useActionState(submitPhysicalCount.bind(null, slug, branch, request), {});
  const chosen = products.filter((product) => counts[product.id]?.trim());
  const lines = chosen.map((product) => ({
    product: product.id, unit: product.unit, expected: product.expected, counted: counts[product.id],
  }));
  const invalid = chosen.some((product) => {
    const value = counts[product.id];
    return !/^\d{1,9}(\.\d{1,3})?$/.test(value) || (product.whole && !Number.isInteger(Number(value)));
  });
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = products.filter((product) => words.every((word) => `${product.name} ${product.sku ?? ""}`.toLowerCase().includes(word)));

  return <section className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5" aria-labelledby="count-stock">
    <div>
      <h2 id="count-stock" className="text-lg font-semibold">Count stock</h2>
      <p className="mt-1 text-sm text-muted-foreground">Leave products you didn’t count blank. Enter 0 if none are on hand.</p>
    </div>
    {result.ok ? <div className="space-y-3">
      <p role="status" className="font-medium">{result.message}</p>
      <button type="button" className={stationSecondary} onClick={() => window.location.reload()}>Start another count</button>
    </div> : <form action={submit} className="space-y-4">
      <label className="block text-sm font-semibold">Find a product
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} className={stationControl} placeholder="Product name or SKU" />
      </label>
      <input type="hidden" name="lines" value={JSON.stringify(lines)} />
      {matches.length ? <ul className="max-h-[52vh] divide-y divide-border overflow-y-auto pr-2">
        {matches.map((product) => <li key={product.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="min-w-0 flex-1 break-words">
            <p className="font-semibold">{product.name}</p>
            <p className="text-sm text-muted-foreground">{product.mixed ? "Stock units need review" : `On hand ${number.format(product.expected)} ${product.unit}`}</p>
          </div>
          {!product.mixed && <label className="w-32 text-sm font-medium">
            Counted ({product.unit})
            <input aria-label={`Counted ${product.name} in ${product.unit}`} className={stationControl} inputMode={product.whole ? "numeric" : "decimal"}
              maxLength={13} value={counts[product.id] ?? ""} onChange={(event) => setCounts({ ...counts, [product.id]: event.target.value })} />
          </label>}
        </li>)}
      </ul> : <p role="status">No products found.</p>}
      {result.message && <p role="alert" className="text-sm font-medium">{result.message}</p>}
      {invalid && <p role="status" className="text-sm">Check the quantities. Use whole numbers where required and up to three decimal places.</p>}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
        <p className="text-sm">{chosen.length} products counted</p>
        <button className={stationPrimary} disabled={pending || invalid || chosen.length < 1 || chosen.length > 500}>
          {pending ? "Submitting…" : "Submit for review"}
        </button>
      </div>
    </form>}
  </section>;
}

export function PhysicalCountReview({ slug, entry }: { slug: string; entry: PhysicalCountWorkspace["pending"][number] }) {
  const [result, review, pending] = useActionState(reviewPhysicalCount.bind(null, slug, entry.id), {});
  return <details className="rounded-lg border border-border p-3">
    <summary className="cursor-pointer py-2 font-medium">
      {entry.countedBy} · {entry.lines.length} products · {entry.id.slice(0, 8).toUpperCase()}
    </summary>
    <ul className="divide-y divide-border">
      {entry.lines.map((line, index) => <li key={index} className="py-2">
        <p className="font-medium">{line.name}</p>
        <p className="text-sm">
          On hand {number.format(line.expected)} · Counted {number.format(line.counted)} · Difference {line.counted > line.expected ? "+" : ""}{number.format(line.counted - line.expected)} {line.unit}
        </p>
      </li>)}
    </ul>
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
