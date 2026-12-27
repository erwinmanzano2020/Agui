"use client";

import { useActionState, useState } from "react";
import type { StockReturnDetails } from "@/lib/db.types";
import { stationControl, stationPrimary } from "../../../station-controls";
import { formatNetKg } from "../../../quantity-format";
import { recordReturn } from "./actions";

const quantity = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 3 });

export function ReturnForm({ slug, release, request, lines }: {
  slug: string; release: string; request: string; lines: StockReturnDetails["lines"];
}) {
  const [state, action, pending] = useActionState(recordReturn.bind(null, slug, release, request), {});
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [received, setReceived] = useState(false);
  function field(name: string) {
    return { name, value: draft[name] ?? "", onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const value = event.target.value;
      setDraft((current) => ({ ...current, [name]: value }));
    } };
  }
  if (!lines.some((line) => line.remaining > 0)) return <p role="status">All stock on this release has already been returned.</p>;

  return <form action={action} className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
    <p className="text-sm text-muted-foreground">Enter only what arrived. Use the unit shown for each product. Stock kept for checking stays out of available inventory.</p>
    {lines.map((line) => <fieldset key={line.product} className="space-y-2 rounded-lg border border-border p-3" disabled={pending || line.remaining <= 0}>
      <legend className="px-1 font-semibold">{line.name}</legend>
      <p className="text-sm">Sent {line.display} · {quantity.format(line.remaining)} {line.unit} still eligible</p>
      {line.remaining > 0 && <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-sm font-medium">Restock ({line.unit})
          <input aria-label={`Restock ${line.name} in ${line.unit}`} type="number" inputMode={line.whole ? "numeric" : "decimal"}
            {...field(`restocked:${line.product}`)} className={stationControl} min={0} max={line.remaining} step={line.whole ? 1 : 0.001} />
        </label>
        <label className="text-sm font-medium">Keep for checking ({line.unit})
          <input aria-label={`Keep ${line.name} for checking in ${line.unit}`} type="number" inputMode={line.whole ? "numeric" : "decimal"}
            {...field(`held:${line.product}`)} className={stationControl} min={0} max={line.remaining} step={line.whole ? 1 : 0.001} />
        </label>
      </div>}
      {line.weightMode === "fixed" && line.fixedWeightG != null && <p className="text-sm">
        Saved release weight {formatNetKg(line.fixedWeightG)} per box
      </p>}
      {line.weightMode === "variable" && <div className="grid gap-2 sm:grid-cols-2">
        {Number(draft[`restocked:${line.product}`]) > 0 && <label className="text-sm font-medium">Restock net kg
          <input {...field(`restocked_weight_g:${line.product}`)} className={stationControl} inputMode="decimal" required />
        </label>}
        {Number(draft[`held:${line.product}`]) > 0 && <label className="text-sm font-medium">For checking net kg
          <input {...field(`held_weight_g:${line.product}`)} className={stationControl} inputMode="decimal" required />
        </label>}
      </div>}
    </fieldset>)}
    <label className="block text-sm font-medium">Reason for return
      <textarea className={stationControl} {...field("reason")} required maxLength={240} rows={2} />
    </label>
    <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
      <input className="size-5" type="checkbox" name="received" value="yes" checked={received} onChange={(event) => setReceived(event.target.checked)} required /> The returned stock has arrived.
    </label>
    {state.error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{state.error}</p>}
    <button className={stationPrimary} disabled={pending}>{pending ? "Recording…" : "Record return"}</button>
  </form>;
}
