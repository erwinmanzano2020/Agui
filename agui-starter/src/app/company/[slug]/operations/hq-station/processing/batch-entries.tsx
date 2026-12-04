"use client";

import { useState } from "react";
import { ProductPicker } from "../../product-picker";
import { StationDialog, stationPrimary, stationSecondary } from "../../station-dialog";
import { describeAvailable, showQuantities, StationQuantity, type StockAvailability, type StockLine } from "../../station-quantity";
import type { PickerProduct } from "../../types";

export function BatchRows({ id, title, rows, stock, onPick, addLabel, onChange, onRemove }: {
  id: string; title: string; rows: StockLine[]; stock?: StockAvailability; onPick?: () => void; addLabel: string;
  onChange: (line: StockLine) => void; onRemove?: (product: string) => void;
}) {
  const [editing, setEditing] = useState<StockLine | null>(null);
  return <section aria-labelledby={id} className={`min-h-52 min-w-0 rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5 ${stock ? "" : "hq-soft-panel"}`}>
    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
      <h2 id={id} tabIndex={-1} className="text-xl font-semibold tracking-tight">{title}</h2>
      {onPick && <button type="button" className={stationSecondary} onClick={onPick}>{addLabel}</button>}
    </header>
    {rows.length === 0 ? <p className="mt-5 text-sm text-muted-foreground">No items yet.</p> :
      <ul className="mt-3 space-y-2">
        {rows.map((line) => {
          const { product } = line;
          const quantity = showQuantities(line);
          return <li key={product.id} className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="break-words text-base font-semibold leading-snug">{product.name}</p>
              {product.caption && <p className="text-sm text-muted-foreground">{product.caption}</p>}
              {stock && <p className="text-sm text-muted-foreground">{describeAvailable(product, stock)}</p>}
            </div>
            {onRemove && <button type="button" className="min-h-11 px-2 text-sm underline"
              onClick={() => onRemove(product.id)} aria-label={`Remove ${product.name}`}>Remove</button>}
          </div>
          <button type="button" id={`${id}-${product.id}`} onClick={() => setEditing(line)}
            aria-label={`${quantity || "Enter quantity"} · ${product.name}`}
            className="hq-soft-panel mt-3 flex min-h-16 w-full items-center justify-between gap-2 rounded-xl border border-border px-4 py-2 text-left font-semibold hover:border-current">
            <span className={quantity ? "text-2xl leading-tight tabular-nums" : "text-base"}>{quantity || "Enter quantity"}</span>
            <span aria-hidden="true" className="shrink-0 rounded-md bg-card px-2 py-1 text-sm">{quantity ? "I-edit" : "+"}</span>
          </button>
        </li>;
        })}
      </ul>}
    {editing && <StationQuantity options={[editing.product]} initial={[editing]} stock={stock} amountOnly
      quantityPrompt="Enter quantity" onDismiss={() => setEditing(null)} onAdd={(line) => {
        onChange(line);
        setEditing(null);
      }} />}
  </section>;
}

export function BatchPicker({ title, products, lines, stock, onPick, close }: {
  title: string; products: PickerProduct[]; lines: StockLine[]; stock?: StockAvailability;
  onPick: (product: PickerProduct) => void; close: () => void;
}) {
  const [query, setQuery] = useState("");
  const [choices, setChoices] = useState<PickerProduct[]>([]);
  const [notice, setNotice] = useState("");
  function pick(product: PickerProduct) {
    onPick(product);
    setNotice(lines.some((line) => line.product.id === product.id)
      ? `${product.name} is already in the batch.` : `${product.name} added.`);
    setChoices([]);
  }
  return <StationDialog title={title} onDismiss={close} wide>
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <p role="status" className="text-sm">{notice || `${lines.length} selected`}</p>
        <button type="button" className={stationPrimary} onClick={close}>Done</button>
      </div>
      {choices.length > 0 ? <div className="space-y-2">
        <button className={stationSecondary} onClick={() => setChoices([])}>Back to products</button>
        <div className="grid gap-2 sm:grid-cols-2">
          {choices.map((product) => <button type="button" className={`${stationSecondary} text-left`} key={product.id}
            disabled={Boolean(stock && (stock.get(product.id)?.quantity ?? 0) <= 0)} onClick={() => pick(product)}>
            <span className="block font-semibold">{product.name}</span>
            <span className="block text-sm">{[product.brand, product.form, product.caption, product.sku].filter(Boolean).join(" · ")}</span>
            {stock && <span className="block text-sm">{describeAvailable(product, stock)}</span>}
          </button>)}
        </div>
      </div> : <div className="max-h-[55dvh] space-y-3 overflow-y-auto">
        <ProductPicker products={products} lines={lines} stock={stock} query={query} setQuery={setQuery}
          onSelect={(options) => options.length === 1 ? pick(options[0]) : setChoices(options)} />
      </div>}
    </div>
  </StationDialog>;
}
