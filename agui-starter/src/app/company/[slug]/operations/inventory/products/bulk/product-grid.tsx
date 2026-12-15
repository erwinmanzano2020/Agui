"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { CatalogBulkRow, CatalogChoice } from "@/lib/db.types";
import { stationControl, stationPrimary, stationSecondary } from "../../../station-controls";
import type { CatalogGroup, PickerSettings } from "../../../types";
import { saveCatalogBulk } from "../catalog-management-actions";
import { choicesFor, optionValues } from "../catalog-options";

function toRow(item: PickerSettings): CatalogBulkRow {
  return {
    id: item.id, version: item.edit_version ?? "", name: item.name, sku: item.sku ?? "",
    group_id: item.group_id ?? "", brand: item.brand ?? "", form: item.form ?? "",
    pack_format: item.pack_format ?? "", pack_size: item.pack_size ?? "", pack_unit: item.pack_unit ?? "",
  };
}

const fields = [
  ["name", "Name"], ["sku", "SKU"], ["group_id", "Group"], ["brand", "Brand"], ["form", "Form / Size"],
  ["pack_format", "Pack"], ["pack_size", "Pack size"], ["pack_unit", "Size unit"],
] as const;
type Editable = typeof fields[number][0];
const groupLabel = (group: CatalogGroup) => [group.department, group.category, group.name].filter(Boolean).join(" / ");
const cellInput = stationControl + " mt-0 min-w-0 rounded-sm bg-background px-2 py-1";

export function ProductGrid({ slug, products, groups, options }: {
  slug: string; products: PickerSettings[]; groups: CatalogGroup[]; options: CatalogChoice[];
}) {
  const router = useRouter();
  const [edits, setEdits] = useState<Record<string, CatalogBulkRow>>({});
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("");
  const [review, setReview] = useState(false);
  const [status, setStatus] = useState<{ error?: string; message?: string }>({});
  const [pending, startSave] = useTransition();
  const changes = Object.values(edits);
  const originals = new Map(products.map((product) => [product.id, product]));
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = products.filter((product) => {
    const draft = edits[product.id] ?? toRow(product);
    return (!group || product.group_id === group) && words.every((word) =>
      [draft.name, draft.sku, draft.brand, draft.form, product.section].join(" ").toLowerCase().includes(word));
  });
  const brands = choicesFor(options, "brand");
  const forms = choicesFor(options, "form");
  const sizeUnits = choicesFor(options, "unit").filter((value) => value.length <= 15);

  function edit(product: PickerSettings, field: Editable, value: string) {
    const original = toRow(product);
    setEdits((current) => {
      const next = { ...(current[product.id] ?? original), [field]: value };
      const result = { ...current };
      if (fields.every(([key]) => next[key] === original[key])) delete result[product.id];
      else result[product.id] = next;
      return result;
    });
    setStatus({});
  }

  function save() {
    startSave(async () => {
      try {
        const result = await saveCatalogBulk(slug, changes);
        setStatus(result);
        if (result.message) {
          setEdits({});
          setReview(false);
          router.refresh();
        }
      } catch {
        setStatus({ error: "Could not confirm the save. Reload to check what was saved." });
      }
    });
  }

  function showValue(field: Editable, value: string) {
    if (field !== "group_id") return value || "Blank";
    const match = groups.find((entry) => entry.id === value);
    return match ? groupLabel(match) : "No group";
  }

  return <div className="space-y-4">
    <div className="flex flex-wrap items-end gap-3">
      <label className="min-w-48 flex-1 text-sm font-medium">Find a product
        <input type="search" className={stationControl} value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>
      <label className="min-w-44 text-sm font-medium">Product group
        <select className={stationControl} value={group} onChange={(event) => setGroup(event.target.value)}>
          <option value="">All groups</option>
          {groups.map((entry) => <option key={entry.id} value={entry.id}>{groupLabel(entry)}</option>)}
        </select>
      </label>
      <button type="button" className={stationSecondary} disabled={pending} onClick={() => router.refresh()}>Refresh options</button>
    </div>
    {status.error && <p role="alert" className="rounded-lg border border-border p-3">{status.error}</p>}
    {status.message && <p role="status" className="rounded-lg border border-border p-3">{status.message}</p>}
    {review ? <section className="space-y-3 rounded-xl border border-border bg-card p-4" aria-label="Review product changes">
      <h2 className="font-semibold">Review product changes</h2>
      <ul className="max-h-[55vh] divide-y divide-border overflow-auto">
        {changes.map((row) => {
          const product = originals.get(row.id);
          if (!product) return null;
          const previous = toRow(product);
          return <li key={row.id} className="space-y-1 py-2">
            <strong>{product.name}</strong>
            {fields.filter(([key]) => row[key] !== previous[key]).map(([key, label]) =>
              <p key={key} className="text-sm">{label} · {showValue(key, previous[key])} → <strong>{showValue(key, row[key])}</strong></p>)}
          </li>;
        })}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={stationSecondary} disabled={pending} onClick={() => setReview(false)}>Back to table</button>
        <button type="button" className={stationPrimary} disabled={pending || changes.length > 100} onClick={save}>
          {pending ? "Saving…" : "Save all changes"}
        </button>
      </div>
    </section> : <>
      <div className="overflow-auto rounded-xl border border-border" tabIndex={0} role="region" aria-label="Editable product table">
        <table className="min-w-[78rem] table-fixed border-collapse text-sm">
          <caption className="sr-only">Edit active product variants</caption>
          <thead className="bg-muted">
            <tr>{fields.map(([key, label]) => <th scope="col" key={key}
              className={"border-b border-r border-border px-2 py-3 text-left " + (key === "name" || key === "group_id" ? "w-56" : "w-28")}>
              {label}
            </th>)}<th scope="col" className="w-24 px-2 text-left">Stock unit</th></tr>
          </thead>
          <tbody>
            {shown.map((product) => {
              const row = edits[product.id] ?? toRow(product);
              return <tr key={product.id} className={edits[product.id] ? "bg-emerald-50 dark:bg-emerald-950/30" : "even:bg-muted/35"}>
                {fields.map(([key, label]) => {
                  const aria = label + " for " + product.name;
                  const selectChoices = key === "brand" ? optionValues(brands, row.brand) :
                    key === "form" ? optionValues(forms, row.form) :
                    key === "pack_unit" ? optionValues(sizeUnits, row.pack_unit, true) : null;
                  return <td key={key} className="border-b border-r border-border p-1">
                    {key === "group_id" ? <select aria-label={aria} className={cellInput} value={row[key]}
                      onChange={(event) => edit(product, key, event.target.value)}>
                      <option value="">Choose group</option>
                      {groups.map((entry) => <option key={entry.id} value={entry.id}>{groupLabel(entry)}</option>)}
                    </select> : selectChoices ? <select aria-label={aria} className={cellInput} value={row[key]}
                      onChange={(event) => edit(product, key, event.target.value)}>
                      <option value="">{key === "brand" ? "Unbranded" : key === "form" ? "Standard" : "—"}</option>
                      {selectChoices.map((value) => <option key={value}>{value}</option>)}
                    </select> : <input aria-label={aria} className={cellInput} value={row[key]}
                      maxLength={key === "name" ? 120 : key === "sku" ? 50 : key === "pack_format" ? 30 : 11}
                      readOnly={key === "name" && product.name_editable === false}
                      inputMode={key === "pack_size" ? "decimal" : undefined}
                      onChange={(event) => edit(product, key, event.target.value)} />}
                  </td>;
                })}
                <td className="border-b border-border px-2">{product.base_unit}</td>
              </tr>;
            })}
          </tbody>
        </table>
      </div>
      {!shown.length && <p role="status">No products match your filters.</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={stationPrimary} disabled={!changes.length || changes.length > 100}
          onClick={() => { setStatus({}); setReview(true); }}>Review changes</button>
        <p className="text-sm" aria-live="polite">{changes.length} changed {changes.length === 1 ? "row" : "rows"}
          {changes.length > 100 && " · Save up to 100 rows at a time."}</p>
      </div>
    </>}
  </div>;
}
