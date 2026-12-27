"use client";

import type { PlanningWeights } from "@/lib/db.types";
import type { PickerLayout } from "@/lib/operations-picker-layout.types";

import { useActionState, useState } from "react";
import Link from "next/link";
import type { PlanningGroup, PlanningProduct, PlanningSupply, StockPlanning } from "@/lib/db.types";
import { formatStockQuantity, formatUnitLabel } from "../station-quantity";
import type { ProcessingData } from "@/lib/operations-processing.types";
import { saveProcessingSchedule } from "./actions";
import type { PickerProduct } from "../types";
import { StationDialog } from "../station-dialog";
import { stationControl, stationPrimary, stationSecondary } from "../station-controls";
import { PlanningSummary } from "./planning-summary-view";
import { DailyUsage, ForecastSource, PlanningForm, SupplyActions } from "./planning-controls";
import { addPlanningDays } from "./forecast";
import { planningCoverage, summarizePlanning } from "./planning-summary";

const number = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 3 });
const rounded = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 1 });
const date = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeZone: "UTC" });
const dateLabel = (value: string) => date.format(new Date(value));
const panel = "rounded-xl border border-border bg-card p-4";
const field = "block space-y-1 font-medium";

function daysLabel(value: number) {
  if (value === 0) return "0 days";
  if (value < 1) return "Less than 1 day";
  return `~${rounded.format(value)} ${value === 1 ? "day" : "days"}`;
}

function quantityLabel(quantity: number, unit: string, product?: PickerProduct) {
  return product ? formatStockQuantity(product, quantity, unit) : `${number.format(quantity)} ${formatUnitLabel(unit, quantity)}`;
}

function supplyLabel(supply: PlanningSupply) {
  return supply.kind === "batch" ? "Batch ready" : "Delivery";
}

function forecastBasis(item: PlanningProduct) {
  return item.historyModel && item.historyModel !== "recent" ? ` · ${item.historyModel} pattern` : "";
}

function historyProgress(item: PlanningProduct, source: StockPlanning["source"]) {
  if (item.usageDays < 7) return `${item.usageDays} of 7 ${source === "dispatch" ? "calendar" : "usage"} days`;
  if (!item.usageRecent) return "Needs activity in the past 7 days";
  if ((item.activeDays ?? 0) < 3) return `${item.activeDays ?? 0} of 3 days with usage`;
  return `${item.usageDays} ${source === "dispatch" ? "calendar" : "recorded"} days`;
}

function SupplyForm({ slug, data, product, requestId }: {
  slug: string; data: StockPlanning; product: PlanningProduct; requestId: string;
}) {
  const [kind, setKind] = useState<"delivery" | "batch">("delivery");
  const batches = data.batches.filter((batch) => !batch.output || batch.output === product.id);
  return <section className={panel + " space-y-2"}>
    <h3 className="font-semibold">Confirm expected supply</h3>
    <p className="text-sm text-muted-foreground">Enter an agreed date and the quantity still expected.</p>
    <PlanningForm slug={slug} branch={data.branch.id} product={product.id} button="Confirm supply">
      <input type="hidden" name="intent" value="confirm" />
      <input type="hidden" name="request" value={requestId} />
      <label className={field}>Supply type
        <select name="kind" className={stationControl} value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}>
          <option value="delivery">Delivery</option>
          <option value="batch" disabled={!batches.length}>Open processing batch</option>
        </select>
      </label>
      {kind === "batch" ? <label className={field}>Open batch
        <select name="batch" required className={stationControl} defaultValue="">
          <option value="">Choose a batch</option>
          {batches.map((batch) => <option key={batch.id} value={batch.id}>{batch.name}</option>)}
        </select>
      </label> : <label className={field}>Supplier or delivery reference
        <input name="reference" className={stationControl} required maxLength={100} />
      </label>}
      <div className="grid gap-2 sm:grid-cols-2">
        <label className={field}>Confirmed date
          <input type="date" name="day" min={data.today} max={addPlanningDays(data.today, 366)} className={stationControl} required />
        </label>
        <label className={field}>Remaining quantity ({product.unit})
          <input type="number" name="quantity" min="0.001" max="100000000" step="0.001" inputMode="decimal" className={stationControl} required />
        </label>
      </div>
    </PlanningForm>
  </section>;
}

function ScheduleForm({ slug, data, product, templates, requestId, suggested, catalog }: {
  slug: string; data: StockPlanning; product: PlanningProduct; templates: ProcessingData["templates"]; requestId: string; suggested?: number; catalog: PickerProduct[];
}) {
  const [result, save, pending] = useActionState(saveProcessingSchedule.bind(null, slug, data.branch.id, product.id), {});
  const eligible = templates.filter((template) => (template.outputs ?? [template.output]).includes(product.id));
  const [templateId, setTemplate] = useState(eligible[0]?.id ?? "");
  const [start, setStart] = useState(data.today);
  const [quantity, setQuantity] = useState<string>();
  const [ready, setReady] = useState<string>();
  const selected = eligible.find((template) => template.id === templateId);
  if (!eligible.length) return null;
  const unit = formatUnitLabel(product.unit, 1);
  const sameUnit = catalog.some((item) => item.id === selected?.output && formatUnitLabel(item.unit, 1) === unit);
  const minimum = sameUnit ? selected?.minOutput ?? 0 : 0;
  const base = catalog.find((item) => item.id === product.id);
  const whole = base?.units.some((entry) => entry.whole && formatUnitLabel(entry.label, 1) === unit && (entry.factor ?? 1) === 1);
  const target = Math.max(suggested ?? 0, minimum);
  const estimate = target > 0 ? String(whole ? Math.ceil(target) : target) : "";
  return <details className={panel}>
    <summary className="min-h-10 cursor-pointer font-semibold">Schedule a batch</summary>
    <form action={save} className="space-y-2">
      <input type="hidden" name="request" value={requestId} />
      <fieldset disabled={pending || !!result.message} className="grid gap-2 sm:grid-cols-2">
        <label className={field}>Processing template<select name="template" className={stationControl} required value={templateId} onChange={(event) => { setTemplate(event.target.value); setQuantity(undefined); setReady(undefined); }}>
          {eligible.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
        </select></label>
        <label className={field}>Target quantity ({formatUnitLabel(product.unit, 1)})
          <input name="quantity" type="number" step={whole ? "1" : "0.001"} min={whole ? 1 : 0.001} max="100000000"
            value={quantity ?? estimate} onChange={(event) => setQuantity(event.target.value)}
            required className={stationControl} />
        </label>
        <label className={field}>Start date<input name="start" type="date" min={data.today} value={start} onChange={(event) => setStart(event.target.value)} required className={stationControl} /></label>
        <label className={field}>Expected ready date<input name="ready" type="date" min={start || data.today}
          value={ready ?? (start && selected?.durationDays != null ? addPlanningDays(start, selected.durationDays) : "")}
          onChange={(event) => setReady(event.target.value)} required className={stationControl} /></label>
        <button className={stationPrimary}>{pending ? "Saving…" : "Schedule batch"}</button>
      </fieldset>
      {result.error && <p role="alert">{result.error}</p>}
      {result.message && <p role="status">{result.message}</p>}
    </form>
  </details>;
}

function CancelSchedule({ slug, branch, id }: { slug: string; branch: string; id: string }) {
  const [result, save, pending] = useActionState(saveProcessingSchedule.bind(null, slug, branch, ""), {});
  return <form action={save}>
    <input type="hidden" name="request" value={id} /><input type="hidden" name="intent" value="cancel" />
    <button className={stationSecondary} disabled={pending}>Cancel scheduled batch</button>
    {result.error && <p role="alert">{result.error}</p>}
  </form>;
}

function ProductPlanning({ slug, data, product, requestId, receipt, catalogItem, catalog, templates, group, weights, lead, recordUsage, close }: {
  slug: string; data: StockPlanning; product: PlanningProduct; requestId: string; receipt: string | null;
  templates: ProcessingData["templates"]; catalog: PickerProduct[]; group?: PlanningGroup; weights: PlanningWeights; lead: Record<string, number>; catalogItem?: PickerProduct; recordUsage: () => void; close: () => void;
}) {
  const coverage = planningCoverage(catalog, group ? [group] : [], weights, lead)(product, data.today);
  const target = summarizePlanning([{ item: product, catalog: catalogItem }], group, data.today, weights, false, lead);
  const suggested = target.useKg ? undefined : target.suggested || undefined;
  const targetAmount = (value: number) => quantityLabel(value, target.unit, target.useKg ? undefined : catalogItem);
  const supply = receipt ? product.supply.filter((entry) => entry.kind === "delivery") : product.supply;
  return <StationDialog title={product.name} subtitle={data.branch.name} onDismiss={close} wide>
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-3">
        <div className={panel}><p>Available</p>
          <strong>{product.available === null ? "Unknown" : quantityLabel(product.available, product.unit, catalogItem)}</strong>
          {target.useKg && <p className="text-sm">{target.available === null ? "Verified kg unavailable" : targetAmount(target.available)}</p>}
        </div>
        <div className={panel}><p>Days on hand</p><strong>{target.days === null ? "Unavailable" : daysLabel(target.days)}</strong></div>
        <div className={panel}><p>Recent usage</p>
          <strong>{target.rate === null ? "Need more history" : `${rounded.format(target.rate)} ${target.unit}/day`}</strong>
          <p className="text-sm">{target.useKg && weights[product.id] ? data.source === "dispatch"
            ? "Uses completed days of verified dispatch weight." : "Choose Send Stock as the forecast source for verified box weights."
            : <>{historyProgress(product, data.source)}{forecastBasis(product)}</>}</p>
        </div>
      </div>
      {target.minimum !== null && target.maximum !== null && <p>
        Suggested min {targetAmount(target.minimum)} · Suggested max {targetAmount(target.maximum)}
        {target.suggested > 0 && <> · Restock {targetAmount(target.suggested)}</>}
      </p>}
      {coverage.shortage !== null && !coverage.outOfStock && <p role="status">
        Expected shortage around {dateLabel(addPlanningDays(data.today, Math.floor(coverage.shortage)))} at the current usage rate.
      </p>}
      {!!supply.length && <section className={panel + " space-y-2"}>
        <h3 className="font-semibold">Confirmed supply</h3>
        <ul className="divide-y divide-border">
          {supply.map((entry) => <li key={entry.id} className="space-y-2 py-2">
            <div><strong>{supplyLabel(entry)} · {entry.label}</strong>
              <p>{dateLabel(entry.day)} · {quantityLabel(entry.quantity, entry.unit, catalogItem)}
                {entry.day < data.today && " · Overdue"}{!entry.matchesUnit && " · Check stock unit"}</p>
            </div>
            {entry.scheduled ? entry.batch ? <Link className="underline" href={`/company/${slug}/operations/hq-station/processing?batch=${entry.batch}`}>Open batch</Link>
              : <CancelSchedule slug={slug} branch={data.branch.id} id={entry.id} />
              : <SupplyActions slug={slug} data={data} item={product} supply={entry} receipt={receipt} />}
          </li>)}
        </ul>
        <p className="text-sm text-muted-foreground">Match posted receipts to reduce the quantity still expected.</p>
      </section>}
      {!receipt && <ScheduleForm slug={slug} data={data} product={product} templates={templates} requestId={requestId} suggested={suggested} catalog={catalog} />}
      {!receipt && <SupplyForm slug={slug} data={data} product={product} requestId={requestId} />}
      {data.source === "recorded" && !receipt && <button type="button" className={stationSecondary} onClick={recordUsage}>Record usage</button>}
    </div>
  </StationDialog>;
}

export function PlanningBoard({ slug, data, initialFilter, initialItem, requestId, receipt, receiptProducts, catalog, groups, initialGroup, templates, showSettings, layout, weights, lead }: {
  initialFilter: "all" | "attention";
  slug: string; data: StockPlanning; initialItem?: string; requestId: string; receipt: string | null; receiptProducts: string[]; catalog: PickerProduct[]; groups: PlanningGroup[]; templates: ProcessingData["templates"]; initialGroup?: string; showSettings?: boolean; layout?: PickerLayout; weights: PlanningWeights; lead: Record<string, number>;
}) {
  const [filter, setFilter] = useState<"all" | "attention" | "missing">(initialFilter);
  const [usage, setUsage] = useState<{ product?: string }>();
  const hasDataGap = (item: PlanningProduct) => (item.available !== null || item.usageDays > 0 || item.supply.length > 0)
    && item.dailyUse === null;
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | undefined>(initialItem);
  const product = data.products.find((item) => item.id === selected);
  const catalogById = new Map(catalog.map((entry) => [entry.id, entry]));
  const calculate = planningCoverage(catalog, groups, weights, lead);
  const rows = data.products.map((item) => ({ item, coverage: calculate(item, data.today) }));
  const attention = rows.filter((row) => row.coverage.attention).length;
  const missing = rows.filter((row) => hasDataGap(row.item)).length;
  const receiptsByProduct = new Set(receiptProducts);
  const search = query.trim().toLowerCase().split(/\s+/);
  const visible = rows.filter(({ item, coverage }) =>
    (!receipt || receiptsByProduct.has(item.id))
    && (filter === "all" || (filter === "attention" ? coverage.attention : hasDataGap(item))) && search.every((term) => {
      const product = catalogById.get(item.id);
      return [item.name, item.sku, product?.section, product?.brand, product?.form, product?.product_line]
        .join(" ").toLowerCase().includes(term);
    }));
  if (filter === "attention") visible.sort((a, b) => Number(b.coverage.outOfStock) - Number(a.coverage.outOfStock) ||
    (a.coverage.shortage ?? Infinity) - (b.coverage.shortage ?? Infinity) || a.item.name.localeCompare(b.item.name));

  return <section className="space-y-3" aria-labelledby="coverage-title">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 id="coverage-title" className="text-2xl font-semibold">Stock coverage at {data.branch.name}</h2>
        <p className="text-sm text-muted-foreground">{data.source === "dispatch"
          ? "Estimated from recent Send Stock dispatches."
          : "Estimated from recorded daily sales or usage."}</p>
        <p className="text-sm text-muted-foreground">Shortage watch covers 7 days or through the next confirmed arrival, whichever is later.</p>
      </div>
      {!receipt && data.source === "recorded" && <button type="button" className={stationPrimary} onClick={() => setUsage({})}>
        Record daily usage
      </button>}
    </div>
    {receipt ? <div className={panel + " flex flex-wrap items-center justify-between gap-2"}>
      <strong>Match receipt {receipt.slice(0, 8).toUpperCase()}</strong>
      <Link className="font-medium underline" href={`/company/${slug}/operations/stock-planning?branch=${data.branch.id}`}>Back to planning</Link>
    </div> : <>
      <div className="flex flex-wrap gap-2" aria-label="Coverage filter" role="group">
        <button className={stationSecondary + " hq-choice"} aria-pressed={filter === "attention"} onClick={() => setFilter("attention")}>
          Needs Attention · {attention}
        </button>
        <button className={stationSecondary + " hq-choice"} aria-pressed={filter === "missing"} onClick={() => setFilter("missing")}>
          Needs data · {missing}
        </button>
        <button className={stationSecondary + " hq-choice"} aria-pressed={filter === "all"} onClick={() => setFilter("all")}>All products</button>
      </div>
      <ForecastSource slug={slug} data={data} initiallyOpen={showSettings} />
    </>}
    <input type="search" className={stationControl + " bg-card"} aria-label="Search planning products" placeholder="Search by product name or SKU"
      value={query} onChange={(event) => setQuery(event.target.value)} />
    {!receipt && <PlanningSummary slug={slug} today={data.today} groups={groups} products={data.products} catalog={catalog} layout={layout} weights={weights} lead={lead} source={data.source}
      visibleIds={new Set(visible.map(({ item }) => item.id))} initialGroup={initialGroup} openProduct={setSelected} />}
    {receipt && (visible.length ? <div className="overflow-x-auto rounded-xl border border-border bg-card">
      <table className="w-full min-w-[44rem] text-left">
        <thead className="border-b border-border bg-[var(--hq-soft)]">
          <tr>{["Product","Available","Days on hand","Next confirmed","Next action"].map((label) => <th scope="col" key={label} className="p-3">{label}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-border">
          {visible.map(({ item, coverage }) => <tr key={item.id}>
            <th scope="row" className="p-3">
              <button type="button" className="min-h-11 text-left font-semibold underline decoration-border hover:decoration-current"
                onClick={() => setSelected(item.id)}>{item.name}</button>
            </th>
            <td className="p-3 font-semibold tabular-nums">{item.available === null ? "Unknown" : quantityLabel(item.available, item.unit, catalogById.get(item.id))}</td>
            <td className="p-3">
              {coverage.daysLeft === null ? coverage.rate === 0 ? "No recent usage" : item.available === null ? "Unavailable" : "Needs more history"
                : <><strong>{daysLabel(coverage.daysLeft)}</strong><small className="block text-muted-foreground">{rounded.format(coverage.rate ?? 0)} {formatUnitLabel(coverage.unit, coverage.rate ?? 0)}/day{coverage.unit === item.unit && forecastBasis(item)}</small></>}
              {coverage.daysLeft === null && item.dailyUse === null && item.available !== null && !item.mixed
                && <small className="block text-muted-foreground">{historyProgress(item, data.source)}</small>}
            </td>
            <td className="p-3">{coverage.next ? <>
              <strong>{dateLabel(coverage.next.day)}</strong>
              <small className="block text-muted-foreground">{supplyLabel(coverage.next)} · {quantityLabel(coverage.next.quantity, coverage.next.unit, catalogById.get(item.id))}</small>
            </> : "None confirmed"}</td>
            <td className="p-3">
              {receipt ? <button type="button" className={stationSecondary} onClick={() => setSelected(item.id)}>Review match</button>
                : coverage.attention ? <>
                <strong className="block text-amber-800 dark:text-amber-300">
                  {coverage.outOfStock ? "Out of stock" : coverage.shortage !== null
                    ? `May run short ${dateLabel(addPlanningDays(data.today, Math.floor(coverage.shortage)))}`
                    : coverage.overdue ? "Supply overdue" : "Check units"}
                </strong>
                {coverage.next && (coverage.shortage !== null || coverage.outOfStock) && <small className="block">
                  {supplyLabel(coverage.next)} · {dateLabel(coverage.next.day)}
                </small>}
                <button type="button" className="min-h-11 text-left font-medium underline" onClick={() => setSelected(item.id)}>
                  {coverage.next?.kind === "batch" ? "Review batch timing" : coverage.next || coverage.overdue ? "Review delivery" : "Review stock"}
                </button>
              </> : coverage.coveredThrough ? <span>
                Covered through {dateLabel(coverage.coveredThrough)}{coverage.includesSupply && <small className="block">With confirmed supply</small>}
              </span> : data.source === "recorded" && item.dailyUse === null ? <button type="button"
                className="min-h-11 text-left font-medium underline" onClick={() => setUsage({ product: item.id })}>Record usage</button> : "No forecast"}
            </td>
          </tr>)}
        </tbody>
      </table>
    </div> : <p role="status" className={panel}>No open confirmations match this receipt.</p>)}
    {product && !usage && <ProductPlanning weights={weights} lead={lead} key={product.id} slug={slug} data={data} product={product} requestId={requestId}
      receipt={receipt} catalogItem={catalogById.get(product.id)} catalog={catalog} templates={templates}
      group={groups.find((group) => group.id === catalogById.get(product.id)?.group_id)} recordUsage={() => setUsage({ product: product.id })} close={() => setSelected(undefined)} />}
    {usage && <DailyUsage slug={slug} data={data} catalog={catalog} focusProduct={usage.product} close={() => setUsage(undefined)} />}
  </section>;
}
