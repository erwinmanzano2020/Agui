"use client";

import { useActionState, useState } from "react";
import { stationControl, stationPrimary } from "../../station-controls";
import type { PickerProduct } from "../../types";
import type { ProcessingData } from "@/lib/operations-processing.types";
import { createTemplate, editTemplateVariant } from "./actions";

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
      <details className="space-y-2 rounded-lg border border-border p-3">
        <summary className="min-h-10 cursor-pointer font-medium">Variant rules and batch defaults</summary>
        <label>Auto-include materials with the same group and form as
          <select name="materialRule" className={stationControl}>
            <option value="">Specific materials only</option>
            {products.filter((item) => selected.includes(item.id) && item.group_id && item.form)
              .map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="matchOutput" disabled={!products.find((item) => item.id === output && item.group_id && item.form)} />
          Auto-include outputs with the same group and form as the finished product
        </label>
        <label className="flex items-center gap-2"><input type="checkbox" name="sameBrand" /> Output brand must match a material used</label>
        <label>Smallest practical batch output
          <input name="minimum" type="number" min="0.001" max="1000000" step="0.001" className={stationControl} />
        </label>
        <label>Days from start to ready
          <input name="duration" type="number" min="0" max="90" step="1" className={stationControl} />
        </label>
      </details>
      <button className={stationPrimary} disabled={pending || !selected.length}>Save template</button>
    </form>
  </details>;
}



export function TemplateVariants({ slug, template, products }: {
  slug: string; template: ProcessingData["templates"][number]; products: PickerProduct[];
}) {
  const [state, action, pending] = useActionState(editTemplateVariant.bind(null, slug, template.id), {});
  const names = new Map(products.map((item) => [item.id, item.name]));
  const describe = (ids: string[]) => ids.flatMap((id) => names.get(id) ?? []).join(", ");
  return <details className={panel}>
    <summary className="min-h-10 cursor-pointer font-semibold">{template.name}</summary>
    <div className="space-y-1 text-sm">
      <p><strong>Materials</strong> · {describe(template.materials)}</p>
      <p><strong>Outputs</strong> · {describe(template.outputs ?? [template.output])}</p>
    </div>
    <form action={action} className="space-y-2">
      <fieldset disabled={pending} className="grid gap-2 sm:grid-cols-2">
        <label>Product variant<select name="product" className={stationControl} required defaultValue="">
          <option value="">Choose a variant</option>
          {products.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <label>Link<select name="role" className={stationControl}>
          <option value="material">Material used</option><option value="output">Output made in-house</option>
          <option value="remove">Remove manual link</option>
        </select></label>
        <button className={stationPrimary}>{pending ? "Saving…" : "Save variant link"}</button>
      </fieldset>
      {state.error && <p role="alert">{state.error}</p>}
      {state.saved && <p role="status">Template link saved.</p>}
    </form>
  </details>;
}
