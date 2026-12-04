"use client";

import { useActionState, useState } from "react";
import { stationControl, stationPrimary } from "../../station-controls";
import type { PickerProduct } from "../../types";
import { createTemplate } from "./actions";

const panel = "min-w-0 space-y-4 rounded-xl border border-border bg-card p-4";

export function TemplateForm({ slug, products }: { slug: string; products: PickerProduct[] }) {
  const [state, action, pending] = useActionState(createTemplate.bind(null, slug), {});
  const [output, setOutput] = useState("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const visible = products.filter((p) => p.id !== output &&
    (selected.includes(p.id) || `${p.name} ${p.sku ?? ""}`.toLowerCase().includes(search.trim().toLowerCase())));
  return <details className={panel}>
    <summary className="cursor-pointer font-semibold">Add processing template</summary>
    <form action={action} className="mt-4 grid gap-4">
      {state.error && <p role="alert" className="text-red-700 dark:text-red-300">{state.error}</p>}
      {state.saved && <p role="status">Template saved. You can choose it above.</p>}
      <label>Template name
        <input className={stationControl} name="name" maxLength={100} placeholder="e.g. Make CaraBeef" required />
      </label>
      <label>Finished product
        <select name="output" className={stationControl} required value={output} onChange={(event) => {
          setOutput(event.target.value);
          setSelected((current) => current.filter((id) => id !== event.target.value));
        }}>
          <option value="">Choose a product</option>
          {products.map((product) => <option key={product.id} value={product.id}>{product.name}{product.sku && ` · ${product.sku}`}</option>)}
        </select>
      </label>
      <label>Stages (optional)
        <input className={stationControl} name="stages" maxLength={509} placeholder="Prep, Grind, Pack" />
        <span className="text-sm">Separate stage names with commas.</span>
      </label>
      <fieldset className="space-y-2">
        <legend className="font-medium">Eligible materials</legend>
        <label>Find materials
          <input type="search" className={stationControl} value={search} onChange={(event) => setSearch(event.target.value)} />
        </label>
        {selected.map((id) => <input key={id} type="hidden" name="materials" value={id} />)}
        <div className="grid max-h-52 gap-1 overflow-y-auto sm:grid-cols-2">
          {visible.map((product) => <label key={product.id} className="flex min-h-10 items-center gap-2">
            <input type="checkbox" checked={selected.includes(product.id)} onChange={(event) => setSelected((current) =>
              event.target.checked ? [...current, product.id] : current.filter((id) => id !== product.id))} />
            {product.name}{product.sku && ` · ${product.sku}`}
          </label>)}
        </div>
      </fieldset>
      <button className={stationPrimary} disabled={pending || !selected.length}>Save template</button>
    </form>
  </details>;
}
