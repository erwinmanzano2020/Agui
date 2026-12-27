"use client";

import Link from "next/link";
import { useActionState, useEffect, useState, type ReactNode } from "react";
import type { PlanningProduct, PlanningReceipt, PlanningSupply, PlanningUsageDay, StockPlanning } from "@/lib/db.types";
import { formatStockQuantity, formatUnitLabel, productUnits } from "../station-quantity";
import type { PickerProduct } from "../types";
import { StationDialog } from "../station-dialog";
import { stationControl, stationPrimary, stationSecondary } from "../station-controls";
import { loadPlanningReceipts, loadPlanningUsage, savePlanningInput } from "./actions";
import { addPlanningDays } from "./forecast";

const dateTime = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });
const inputClass = "block space-y-1 font-medium";
const formPanel = "space-y-2 rounded-lg border border-border p-3";

export function PlanningForm({ slug, branch, product = "", children, button }: {
  slug: string; branch: string; product?: string; children: ReactNode; button: string;
}) {
  const [state, action, pending] = useActionState(savePlanningInput.bind(null, slug, branch, product), {});
  return <form action={action} className="space-y-2">
    <fieldset disabled={pending} className="space-y-2">{children}
      <button className={stationPrimary}>{pending ? "Saving…" : button}</button>
    </fieldset>
    {state.error && <p role="alert" className="text-red-700 dark:text-red-300">{state.error}</p>}
    {state.message && <p role="status">{state.message}</p>}
  </form>;
}

export function ForecastSource({ slug, data, initiallyOpen }: { slug: string; data: StockPlanning; initiallyOpen?: boolean }) {
  return <details id="forecast-source" open={initiallyOpen || undefined} className={formPanel}>
    <summary className="min-h-10 cursor-pointer font-medium">Forecast source</summary>
    <PlanningForm slug={slug} branch={data.branch.id} button="Save source">
      <input type="hidden" name="intent" value="source" />
      <label className={inputClass}>Usage source for {data.branch.name}
        <select name="source" className={stationControl} defaultValue={data.source} key={data.source}>
          <option value="dispatch">Send Stock dispatches</option>
          <option value="recorded">Recorded daily sales or usage</option>
        </select>
      </label>
    </PlanningForm>
  </details>;
}

export function DailyUsage({ slug, data, focusProduct, catalog, close }: {
  slug: string; data: StockPlanning; focusProduct?: string; catalog: PickerProduct[]; close: () => void;
}) {
  const yesterday = addPlanningDays(data.today, -1);
  const [day, setDay] = useState(yesterday);
  const [query, setQuery] = useState(() => data.products.find((item) => item.id === focusProduct)?.name ?? "");
  const [amounts, setAmounts] = useState<Record<string, Record<string, string>>>({});
  const [existing, setExisting] = useState<PlanningUsageDay>([]);
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [result, save, pending] = useActionState(savePlanningInput.bind(null, slug, data.branch.id, ""), {});

  useEffect(() => {
    let current = true;
    if (result.savedAt) setAmounts({});
    setLoading(true);
    setLoadError("");
    void loadPlanningUsage(slug, data.branch.id, day).then((rows) => {
      if (!current) return;
      if (rows) setExisting(rows);
      else setLoadError("Could not load this date.");
    }).catch(() => { if (current) setLoadError("Could not load this date."); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [slug, data.branch.id, day, result.savedAt]);

  const catalogById = new Map(catalog.map((item) => [item.id, item]));
  const unitsFor = (item: PlanningProduct) => {
    const product = catalogById.get(item.id);
    return product && product.unit.toLowerCase().trim() === item.unit.toLowerCase().trim() ? productUnits(product)
      : [{ code: "base", label: item.unit, factor: 1, whole: false }];
  };
  const updates = data.products.flatMap((item) => {
    const inputs = unitsFor(item).filter((unit) => amounts[item.id]?.[unit.code]?.trim());
    if (!inputs.length) return [];
    const invalid = inputs.some((unit) => {
      const amount = amounts[item.id][unit.code];
      return !/^\d+(?:\.\d{1,3})?$/.test(amount) || (unit.whole && !Number.isInteger(Number(amount)));
    });
    const total = inputs.reduce((sum, unit) => sum + Number(amounts[item.id][unit.code]) * (unit.factor ?? 1), 0);
    return [{ id: item.id, total: Math.round(total * 1000) / 1000,
      invalid: invalid || total > 100_000_000 || Math.abs(total * 1000 - Math.round(total * 1000)) > 0.00001 }];
  });
  const invalid = updates.some((entry) => entry.invalid);
  const recorded = new Map(existing.map((entry) => [entry.product, entry]));
  const products = data.products.filter((item) => `${item.name} ${item.sku ?? ""}`.toLowerCase().includes(query.trim().toLowerCase()));
  return <StationDialog title="Record daily usage" subtitle={data.branch.name} onDismiss={pending ? undefined : close} wide>
    <form action={save} className="space-y-3">
      <input type="hidden" name="intent" value="usage_batch" />
      {updates.map(({ id, total }) => <input key={id} type="hidden" name={`used:${id}`} value={total} />)}
      <fieldset disabled={pending} className="space-y-3">
        <p>Enter what was sold or used on one completed day. Leave other items blank. Enter 0 for confirmed zero usage.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className={inputClass}>Usage date
            <input name="day" type="date" required className={stationControl} value={day} min={addPlanningDays(data.today, -28)} max={yesterday}
              onChange={(event) => { if (event.target.value) { setDay(event.target.value); setAmounts({}); } }} />
          </label>
          <label className={inputClass}>Find products
            <input type="search" className={stationControl} value={query} onChange={(event) => setQuery(event.target.value)} />
          </label>
        </div>
        {loadError && <p role="alert">{loadError} Choose the date again to retry.</p>}
        {loading ? <p role="status">Loading usage for this date…</p> : !loadError &&
          <div className="max-h-[42dvh] divide-y divide-border overflow-auto rounded-lg border border-border px-3">
            {products.map((item) => {
              const record = recorded.get(item.id);
              const product = catalogById.get(item.id);
              return <div key={item.id} className="space-y-1 py-2">
                <p className="font-medium">{item.name} {record && <small className="text-muted-foreground"> · Saved {product
                  ? formatStockQuantity(product, record.quantity, record.unit) : `${record.quantity} ${formatUnitLabel(record.unit, record.quantity)}`}</small>}</p>
                <div className="flex flex-wrap gap-2">
                  {unitsFor(item).map((unit) => <label key={unit.code} className="w-24 text-sm">
                    {formatUnitLabel(unit.label, 1)}
                    <input type="number" aria-label={`Usage for ${item.name} in ${formatUnitLabel(unit.label, 1)}`}
                      min="0" max="100000000" step={unit.whole ? "1" : "0.001"} inputMode={unit.whole ? "numeric" : "decimal"}
                      autoFocus={item.id === focusProduct && unit.code === unitsFor(item)[0].code}
                      className={stationControl} value={amounts[item.id]?.[unit.code] ?? ""}
                      onChange={(event) => setAmounts((previous) => ({ ...previous, [item.id]:
                        { ...previous[item.id], [unit.code]: event.target.value } }))} />
                  </label>)}
                </div>
              </div>;
            })}
            {!products.length && <p className="py-3">No matching products.</p>}
          </div>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>{updates.length} to save{existing.length > 0 ? ` · ${existing.length} already recorded` : ""}</span>
          <button className={stationPrimary} disabled={pending || loading || !!loadError || invalid || !updates.length || updates.length > 100}>
            {pending ? "Saving…" : "Save daily usage"}
          </button>
        </div>
      </fieldset>
      {invalid && <p role="alert">Check the quantities and use whole numbers where required.</p>}
      {updates.length > 100 && <p role="alert">Save up to 100 products at a time.</p>}
      {result.error && <p role="alert">{result.error}</p>}
      {result.message && <p role="status">{result.message}</p>}
    </form>
  </StationDialog>;
}

function ReceiptMatch({ slug, data, item, supply, delivery }: {
  slug: string; data: StockPlanning; item: PlanningProduct; supply: PlanningSupply; delivery: string | null;
}) {
  const [receipts, setReceipts] = useState<PlanningReceipt[]>();
  const [error, setError] = useState("");
  const [selected, setSelected] = useState("");
  const [quantity, setQuantity] = useState("");
  const [result, save, pending] = useActionState(savePlanningInput.bind(null, slug, data.branch.id, item.id), {});
  useEffect(() => {
    let current = true;
    void loadPlanningReceipts(slug, data.branch.id, supply.id, delivery).then((rows) => {
      if (!current) return;
      const options = rows ?? [];
      setReceipts(options);
      const initial = options.length === 1 ? options[0] : undefined;
      setSelected(initial?.id ?? "");
      setQuantity(initial ? String(Math.min(initial.free, supply.quantity)) : "");
    }).catch(() => { if (current) setError("Could not load posted receipts. Close and try again."); });
    return () => { current = false; };
  }, [slug, data.branch.id, supply.id, supply.quantity, delivery]);

  const maximum = Math.min(receipts?.find((r) => r.id === selected)?.free ?? 0, supply.quantity);
  return <form action={save} className={formPanel}>
    <input name="intent" value="match" type="hidden" />
    <input name="request" value={supply.id} type="hidden" />
    {error ? <p role="alert">{error}</p> : !receipts ? <p role="status">Loading posted receipts…</p> : !receipts.length
      ? <p>No eligible receipt lines for this confirmation.</p> : <fieldset disabled={pending} className="space-y-2">
        <label className={inputClass}>Posted receipt
          <select name="receipt" className={stationControl} required value={selected} onChange={(event) => {
            const receipt = receipts.find((r) => r.id === event.target.value);
            setSelected(event.target.value);
            setQuantity(receipt ? String(Math.min(receipt.free, supply.quantity)) : "");
          }}>
            <option value="">Choose receipt</option>
            {receipts.map((r) => <option key={r.id} value={r.id}>
              {r.delivery.slice(0, 8).toUpperCase()} · {dateTime.format(new Date(r.at))} · {r.free} {item.unit} unmatched
            </option>)}
          </select>
        </label>
        <label className={inputClass}>Quantity to match ({item.unit})
          <input type="number" name="quantity" required min="0.001" max={maximum} step="0.001" className={stationControl}
            value={quantity} onChange={(event) => setQuantity(event.target.value)} />
        </label>
        <button className={stationPrimary} disabled={pending || !selected || Number(quantity) <= 0}>Match receipt</button>
      </fieldset>}
    {result.error && <p role="alert">{result.error}</p>}
    {result.message && <p role="status">{result.message}</p>}
  </form>;
}

export function SupplyActions({ slug, data, item, supply, receipt }: {
  slug: string; data: StockPlanning; item: PlanningProduct; supply: PlanningSupply; receipt: string | null;
}) {
  const [open, setOpen] = useState<"match" | "reschedule" | "cancel">();
  if (receipt && supply.kind !== "delivery") return null;
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2">
      {supply.kind === "delivery" && <button type="button" className={stationSecondary} aria-expanded={open === "match"}
        onClick={() => setOpen(open === "match" ? undefined : "match")}>Match posted receipt</button>}
      {supply.batch && <Link className={stationSecondary + " inline-flex items-center"}
        href={`/company/${slug}/operations/hq-station/processing?batch=${supply.batch}`}>Open batch</Link>}
      {!receipt && <>
        <button type="button" className={stationSecondary} aria-expanded={open === "reschedule"}
          onClick={() => setOpen(open === "reschedule" ? undefined : "reschedule")}>Reschedule</button>
        <button type="button" className={stationSecondary} aria-expanded={open === "cancel"}
          onClick={() => setOpen(open === "cancel" ? undefined : "cancel")}>Cancel</button>
      </>}
    </div>
    {open === "match" && <ReceiptMatch slug={slug} data={data} item={item} supply={supply} delivery={receipt} />}
    {open === "reschedule" && <div className={formPanel}>
      <PlanningForm slug={slug} branch={data.branch.id} button="Save new date">
        <input name="intent" value="reschedule" type="hidden" /><input name="request" value={supply.id} type="hidden" />
        <label className={inputClass}>New confirmed date
          <input name="day" type="date" className={stationControl} required min={data.today} max={addPlanningDays(data.today, 366)}
            defaultValue={supply.day < data.today ? data.today : supply.day} />
        </label>
      </PlanningForm>
    </div>}
    {open === "cancel" && <div className={formPanel}>
      <p>Remove the remaining quantity from the forecast.</p>
      <PlanningForm slug={slug} branch={data.branch.id} button="Cancel confirmation">
        <input name="intent" value="close" type="hidden" /><input name="request" value={supply.id} type="hidden" />
      </PlanningForm>
    </div>}
  </div>;
}
