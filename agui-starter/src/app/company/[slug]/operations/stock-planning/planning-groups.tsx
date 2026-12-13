"use client";

import { useActionState } from "react";
import type { PlanningGroup, PlanningProduct } from "@/lib/db.types";
import { formatStockQuantity, formatUnitLabel } from "../station-quantity";
import { stationControl, stationPrimary } from "../station-controls";
import type { PickerProduct } from "../types";
import { savePlanningGroup } from "./actions";
import { projectCoverage, recommendStock } from "./forecast";

const number = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 2 });

type Row = { item: PlanningProduct; product: PickerProduct };

function totals(rows: Row[], substitutes: boolean) {
  const known = rows.filter(({ item }) => item.available !== null && !item.mixed);
  const units = new Set(rows.map(({ item }) => formatUnitLabel(item.unit, 1)));
  const packSizes = new Set(rows.map(({ product }) => JSON.stringify([product.pack_size ?? null, product.pack_unit ?? null])));
  if (!known.length || units.size !== 1 || packSizes.size !== 1) return { label: "See variant quantities", days: null };
  const amount = known.reduce((sum, { item }) => sum + (item.available ?? 0), 0);
  const rate = known.reduce((sum, { item }) => sum + (item.dailyUse ?? 0), 0);
  const label = number.format(amount) + " " + formatUnitLabel(known[0].item.unit, amount) + " available";
  return { label: known.length === rows.length ? label : label + " from counted variants",
    days: substitutes && rate > 0 && rows.every(({ item }) => item.available !== null && item.dailyUse !== null && !item.mixed)
      ? amount / rate : null };
}

function GroupSettings({ slug, group }: { slug: string; group: PlanningGroup }) {
  const [result, save, pending] = useActionState(savePlanningGroup.bind(null, slug, group.id), {});
  return <details className="rounded-md border border-border p-3">
    <summary className="min-h-9 cursor-pointer font-medium">Stock summary settings</summary>
    <form action={save} className="space-y-2">
      <fieldset disabled={pending} className="grid gap-2 sm:grid-cols-3">
        <label>Break down by
          <select name="breakdown" className={stationControl} defaultValue={group.breakdown}>
            <option value="brand">Brand</option><option value="form">Form or size</option><option value="variant">Variant</option>
          </select>
        </label>
        <label>Restock lead time in days
          <input className={stationControl} type="number" name="restockDays" min="1" max="90" defaultValue={group.restockDays ?? ""} />
        </label>
        <label>Extra stock days
          <input className={stationControl} type="number" name="bufferDays" min="0" max="30" defaultValue={group.bufferDays} required />
        </label>
        <label className="flex items-center gap-2 sm:col-span-3">
          <input type="checkbox" name="substitutes" defaultChecked={group.substitutes} />
          Variants can substitute for each other for group coverage
        </label>
      </fieldset>
      <button className={stationPrimary} disabled={pending}>{pending ? "Saving…" : "Save group settings"}</button>
      {result.error && <p role="alert">{result.error}</p>}
      {result.message && <p role="status">{result.message}</p>}
    </form>
  </details>;
}

export function PlanningGroups({ slug, today, groups, products, catalog, visibleIds, initialGroup, openProduct }: {
  slug: string; today: string; groups: PlanningGroup[]; products: PlanningProduct[]; catalog: PickerProduct[];
  visibleIds: Set<string>; initialGroup?: string; openProduct: (id: string) => void;
}) {
  const catalogById = new Map(catalog.map((item) => [item.id, item]));
  const rowsByGroup = new Map<string, Row[]>();
  for (const item of products) {
    const product = catalogById.get(item.id);
    if (!product?.group_id) continue;
    const rows = rowsByGroup.get(product.group_id) ?? [];
    rows.push({ item, product });
    rowsByGroup.set(product.group_id, rows);
  }

  return <div className="space-y-2">
    {groups.map((group) => {
      const rows = rowsByGroup.get(group.id) ?? [];
      if (group.id !== initialGroup && !rows.some(({ item }) => visibleIds.has(item.id))) return null;
      const total = totals(rows, group.substitutes);
      const alerts = rows.filter(({ item }) => projectCoverage(item, today).attention);
      const firstShortage = rows.map(({ item }) => ({ item, days: projectCoverage(item, today).daysLeft }))
        .filter(({ days }) => days !== null).sort((a, b) => (a.days ?? Infinity) - (b.days ?? Infinity))[0];
      const breakdown = new Map<string, Row[]>();
      for (const row of rows) {
        const key = group.breakdown === "brand" ? row.product.brand || "Unbranded" :
          group.breakdown === "form" ? row.product.form || row.item.name : row.item.name;
        const members = breakdown.get(key) ?? [];
        members.push(row);
        breakdown.set(key, members);
      }
      return <details key={group.id} open={group.id === initialGroup || undefined} className="rounded-xl border border-border bg-card p-3">
        <summary className="min-h-11 cursor-pointer py-2">
          <strong>{group.name}</strong> · {total.label}
          {total.days !== null && ` · ~${number.format(total.days)} days on hand`}
          {alerts.length > 0 && <span className="ml-2 font-semibold text-amber-800 dark:text-amber-300">{alerts.length} need attention</span>}
          {firstShortage && firstShortage.days !== null && firstShortage.days < 7 && <span className="ml-2 text-sm">
            {firstShortage.item.name} {firstShortage.days === 0 ? "is out of stock" : `has ~${number.format(firstShortage.days)} days on hand`}
          </span>}
        </summary>
        <div className="space-y-3">
          {[...breakdown].map(([label, members]) => {
            const subtotal = totals(members, group.substitutes);
            return <section key={label}>
              <h3 className="font-semibold">{label} · {subtotal.label}{subtotal.days !== null && ` · ~${number.format(subtotal.days)} days`}</h3>
              <ul className="divide-y divide-border">
                {members.map(({ item, product }) => {
                  const coverage = projectCoverage(item, today);
                  const rec = group.restockDays && recommendStock(item, today, group.restockDays, group.bufferDays);
                  const whole = product.units.find((unit) => unit.code === "base" || unit.label === product.unit)?.whole;
                  const rounded = (value: number) => whole ? Math.ceil(value) : Math.ceil(value * 1000) / 1000;
                  return <li className="flex flex-wrap items-center justify-between gap-x-3 py-2" key={item.id}>
                    <button className="min-h-10 text-left font-medium underline" onClick={() => openProduct(item.id)}>{item.name}</button>
                    <span>{item.available === null ? "Stock unavailable" : formatStockQuantity(product, item.available, item.unit)}
                      {coverage.daysLeft === null ? " · Days left unavailable" : ` · ~${number.format(coverage.daysLeft)} days left`}
                      {coverage.attention && " · Needs attention"}</span>
                    {rec && <span className="w-full text-sm text-muted-foreground">
                      Suggested minimum {formatStockQuantity(product, rounded(rec.minimum), item.unit)}
                      {" · "}{rec.suggested > 0 ? `Restock ${formatStockQuantity(product, rounded(rec.suggested), item.unit)}` : coverage.shortage !== null || coverage.outOfStock ? "Cover the gap before supply arrives" : "Stock target covered"}
                      {" · "}{group.restockDays} lead days + {group.bufferDays} buffer days
                      {rec.incoming > 0 && ` · ${formatStockQuantity(product, rec.incoming, item.unit)} confirmed within lead time`}
                    </span>}
                  </li>;
                })}
              </ul>
            </section>;
          })}
          <GroupSettings slug={slug} group={group} />
        </div>
      </details>;
    })}
  </div>;
}
