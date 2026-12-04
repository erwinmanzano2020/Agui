"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { CatalogProduct } from "../types";
import type { ProductError } from "../catalog";
import { quickAddProduct } from "./actions";

export function QuickAddProductForm({ slug, onAdded, onCancel }: {
  slug: string;
  onAdded: (product: CatalogProduct) => void;
  onCancel: () => void;
}) {
  const [problem, setProblem] = useState<ProductError | null>(null);
  const [saving, setSaving] = useState(false);
  const request = useRef<string | null>(null);
  const locked = useRef(false);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => { form.current?.querySelector("input")?.focus(); }, []);
  useEffect(() => {
    if (problem?.field) form.current?.querySelector<HTMLInputElement>(`input[name="${problem.field}"]`)?.focus();
  }, [problem]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked.current) return;
    const data = new FormData(event.currentTarget);
    request.current ??= crypto.randomUUID();
    locked.current = true;
    setSaving(true);
    setProblem(null);
    try {
      const result = await quickAddProduct(slug, request.current, data);
      if ("error" in result) setProblem(result);
      else onAdded(result.product);
    } catch {
      setProblem({ error: "We could not confirm the save. Try saving again." });
    } finally {
      locked.current = false;
      setSaving(false);
    }
  }

  return (
    <form ref={form} onSubmit={save} noValidate className="space-y-5">
      <h2 className="text-lg font-semibold">Add product</h2>
      {problem && !problem.field && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{problem.error}</p>}
      <fieldset disabled={saving} className="space-y-4">
        {([
          { name: "name", label: "Product name", placeholder: "e.g. Medium Egg", initial: "", maxLength: 120 },
          { name: "unit", label: "Count stock by", placeholder: "e.g. piece, pack, or kg", initial: "piece", maxLength: 30 },
        ] as const).map(({ name, label, placeholder, initial, maxLength }) => {
          const invalid = problem?.field === name;
          return (
            <div key={name} className="space-y-1">
              <label htmlFor={`quick-product-${name}`} className="font-medium">{label}</label>
              <input id={`quick-product-${name}`} name={name} defaultValue={initial} placeholder={placeholder}
                maxLength={maxLength} required aria-invalid={invalid}
                aria-describedby={invalid ? `quick-${name}-error` : undefined}
                className={`w-full rounded-lg border bg-[hsl(var(--bg-hsl))] px-3 py-2.5 text-base ${invalid ? "border-red-600" : "border-border"}`} />
              {invalid && <p id={`quick-${name}-error`} role="alert" className="text-sm text-red-700 dark:text-red-300">{problem.error}</p>}
            </div>
          );
        })}
      </fieldset>
      <div className="flex flex-wrap items-center gap-4">
        <button disabled={saving} className="rounded-lg bg-[hsl(var(--fg-hsl))] px-4 py-2.5 font-medium text-[color:hsl(var(--bg-hsl))] disabled:opacity-60">
          {saving ? "Saving…" : "Add to delivery"}
        </button>
        <button type="button" disabled={saving} onClick={onCancel} className="px-3 py-2.5 underline">Back to delivery</button>
      </div>
    </form>
  );
}
