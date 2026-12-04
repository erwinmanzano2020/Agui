"use client";

import Link from "next/link";
import { useId, useRef, useState, type FormEvent } from "react";
import type { PickerSettings } from "../../types";
import { savePickerSettings } from "./actions";

const input = "w-full rounded-lg border border-foreground/30 bg-background px-3 py-2.5 text-base";
const link = "inline-flex min-h-10 items-center px-2 underline";
const card = "space-y-4 rounded-xl border border-foreground/20 bg-background p-5";
type EditUnit = PickerSettings["units"][number] & { key: number };

export function PickerSettingsForm({ slug, products }: { slug: string; products: PickerSettings[] }) {
  const productField = useId();
  const [selected, setSelected] = useState("");
  const product = products.find((item) => item.id === selected);

  if (!products.length) return (
    <p>Add a product first. <Link className="underline" href={`/company/${slug}/operations/inventory/products/new`}>Add product</Link></p>
  );

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <label htmlFor={productField} className="font-medium">Product</label>
        <select id={productField} className={input} value={selected} onChange={(event) => setSelected(event.target.value)}>
          <option value="">Choose a product</option>
          {products.map((item) => <option value={item.id} key={item.id}>
            {item.name}{item.sku || item.section ? ` · ${item.sku ?? item.section}` : ""}
          </option>)}
        </select>
      </div>
      {product && <ProductEditor key={product.id} slug={slug} product={product} products={products} />}
    </div>
  );
}

function ProductEditor({ slug, product, products }: { slug: string; product: PickerSettings; products: PickerSettings[] }) {
  const suggestionId = useId();
  const [category, setCategory] = useState(product.category ?? "");
  const [section, setSection] = useState(product.section ?? "");
  const [order, setOrder] = useState(String(product.sort_order ?? 100));
  const [caption, setCaption] = useState(product.caption ?? "");
  const [baseWhole, setBaseWhole] = useState(product.base_whole);
  const [units, setUnits] = useState<EditUnit[]>(() => product.units.map((unit, key) => ({ ...unit, key })));
  const [result, setResult] = useState<{ error: string } | { ok: true } | null>(null);
  const [pending, setPending] = useState(false);
  const nextKey = useRef(units.length);
  const locked = useRef(false);
  const categories = [...new Set(products.flatMap((item) => item.category ? [item.category] : []))].sort();
  const sections = [...new Set(products.flatMap((item) => item.category === category && item.section ? [item.section] : []))].sort();

  function updateUnit(key: number, change: Partial<EditUnit>) {
    setUnits((current) => current.map((unit) => unit.key === key ? { ...unit, ...change } : unit));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked.current) return;
    locked.current = true;
    setPending(true);
    setResult(null);
    try {
      setResult(await savePickerSettings(slug, {
        product: product.id, order, category, section, caption, baseWhole,
        units: units.map(({ label, factor, whole }) => ({ label, factor, whole: baseWhole || whole })),
      }));
    } catch {
      setResult({ error: "We could not confirm the save. Try again." });
    } finally {
      locked.current = false;
      setPending(false);
    }
  }

  return (
    <form onSubmit={save} onChange={() => setResult(null)} className="space-y-4">
      <fieldset disabled={pending} className={card}>
        <legend className="px-2 font-semibold">Picker grouping</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {product.group_id ? <div className="space-y-1 sm:col-span-2">
            <p>{product.category} → {product.section}</p>
            <Link className={link} href={`/company/${slug}/operations/inventory/products/new?group=${product.group_id}`}>
              Change what appears on this group’s cards
            </Link>
          </div> : <>
          <label className="block space-y-1"><span>Category</span>
            <input className={input} value={category} maxLength={80} placeholder="e.g. Rice" list={`${suggestionId}-categories`}
              onChange={(event) => setCategory(event.target.value)} />
            <datalist id={`${suggestionId}-categories`}>
              {categories.map((name) => <option key={name} value={name} />)}
            </datalist>
          </label>
          <label className="block space-y-1"><span>Group heading</span>
            <input className={input} value={section} maxLength={80} placeholder="e.g. 25 kg" list={`${suggestionId}-sections`}
              onChange={(event) => setSection(event.target.value)} />
            <datalist id={`${suggestionId}-sections`}>
              {sections.map((name) => <option key={name} value={name} />)}
            </datalist>
          </label>
          </>}
          <label className="block space-y-1 sm:col-span-2"><span>Tile details (optional)</span>
            <input className={input} value={caption} maxLength={120} placeholder="e.g. 25 kg sealed sack"
              onChange={(event) => setCaption(event.target.value)} />
          </label>
          <label className="block space-y-1"><span>Group position</span>
            <input className={input} value={order} maxLength={4} inputMode="numeric" required
              onChange={(event) => setOrder(event.target.value)} />
            <span className="block text-sm">Lower numbers appear first.</span>
          </label>
        </div>
      </fieldset>
      <fieldset disabled={pending} className={card}>
        <legend className="px-2 font-semibold">Receiving units</legend>
        <p>Stock is counted in <strong>{product.base_unit}</strong>.</p>
        <label className="flex min-h-10 items-center gap-2">
          <input type="checkbox" checked={baseWhole} onChange={(event) => setBaseWhole(event.target.checked)} />
          Whole counts only for this stock unit
        </label>
        {units.map((unit, index) => (
          <fieldset key={unit.key} className="space-y-2 rounded-lg border border-foreground/20 p-3">
            <legend className="px-2 text-sm font-medium">Unit {index + 1}</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block space-y-1"><span>Unit name</span>
                <input className={input} required value={unit.label} maxLength={30} placeholder="e.g. Tray"
                  onChange={(event) => updateUnit(unit.key, { label: event.target.value })} />
              </label>
              <label className="block space-y-1"><span>{product.base_unit} per unit</span>
                <input className={input} required inputMode="decimal" value={unit.factor} maxLength={11}
                  onChange={(event) => updateUnit(unit.key, { factor: event.target.value })} />
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              {!baseWhole && <label className="flex min-h-10 items-center gap-2">
                <input type="checkbox" checked={unit.whole} onChange={(event) => updateUnit(unit.key, { whole: event.target.checked })} />
                Whole counts only
              </label>}
              <button type="button" className={link} onClick={() => {
                setUnits((current) => current.filter((item) => item.key !== unit.key));
                setResult(null);
              }}>Remove unit {index + 1}</button>
            </div>
          </fieldset>
        ))}
        <button type="button" className={link} disabled={units.length >= 8} onClick={() => {
          const key = nextKey.current++;
          setUnits((current) => current.concat({ key, label: "", factor: "", whole: true }));
          setResult(null);
        }}>Add receiving unit</button>
      </fieldset>
      {result && "error" in result && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{result.error}</p>}
      {result && "ok" in result && <p role="status">Settings saved. <Link className="underline" href={`/company/${slug}/operations/staff-station`}>Open Receive stock</Link></p>}
      <button disabled={pending} className="rounded-lg bg-foreground px-4 py-2.5 font-medium text-background disabled:opacity-60">
        {pending ? "Saving…" : "Save settings"}
      </button>
    </form>
  );
}
