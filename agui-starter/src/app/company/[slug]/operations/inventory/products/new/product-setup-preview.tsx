"use client";

import { useState } from "react";
import type { PickerLayout } from "@/lib/operations-picker-layout.types";
import type { PickerProduct } from "../../../types";
import { pickerVariantLabel } from "../../../catalog-guide";
import { groupOptions } from "../../../picker-display";
import { pickerLayoutAppearance, pickerLayoutCardKey, pickerLayoutCardName } from "../../../picker-layout";
import { PickerTileDetails } from "../../../picker-tile-details";
import { formatStockQuantity } from "../../../quantity-format";
import styles from "../../../station-frame.module.css";

type Props = { draft: PickerProduct; products: PickerProduct[]; layout: PickerLayout; groupColor?: string };
const surface = "min-w-0 space-y-3 rounded-xl border border-border bg-card p-3 sm:p-4 lg:sticky lg:top-16";
const selected = "rounded-md border border-[var(--hq-soft-border)] bg-[var(--hq-soft)] px-2 py-1 font-medium";

function cardInfo(options: PickerProduct[], layout: PickerLayout, groupColor?: string) {
  const key = pickerLayoutCardKey(options);
  const groupId = options[0].group_id ?? "";
  const override = layout.groups[groupId]?.cards.find((card) => card.key === key)?.appearance;
  return { key, name: pickerLayoutCardName(options), appearance: pickerLayoutAppearance(options[0].section, options, override, groupColor), override };
}

export function BelongsPreview({ draft, products }: Props) {
  const cards = groupOptions(products);
  return <aside aria-label="ICC location preview" className={surface}>
    <h2 className="font-semibold">ICC location preview</h2>
    <div className="flex flex-wrap gap-1.5 text-sm">
      <span className={selected}>{draft.department || "All departments"}</span>
      <span className={selected}>{draft.category}</span>
    </div>
    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-t border-border pt-2">
      <div className="max-h-60 space-y-2 overflow-auto">
        <p className="font-semibold">{draft.section}</p>
        {cards.map((options) => <p key={pickerLayoutCardKey(options)}
          className={"rounded-md border p-2 text-sm " + (options.some((item) => item.id === draft.id) ? "border-[var(--hq-soft-border)]" : "border-border")}>
          <strong>{pickerLayoutCardName(options)}</strong>
          <span className="block text-muted-foreground">{options.length > 1 ? options.length + " choices" : "Opens quantity"}</span>
        </p>)}
      </div>
      <div className="border-l border-border pl-2 text-sm">
        <p className="mb-2 font-semibold">Jump to group</p>
        <p className="border-l-2 border-[var(--hq-action)] pl-2 font-semibold">{draft.section}</p>
      </div>
    </div>
  </aside>;
}

export function IdentityPreview({ draft, products }: Props) {
  const options = groupOptions(products).find((card) => card.some((item) => item.id === draft.id)) ?? [draft];
  return <aside aria-label="Product identity preview" className={surface}>
    <h2 className="font-semibold">Display name</h2>
    <p className="break-words font-semibold">{draft.name}</p>
    <div className="space-y-2 border-t border-border pt-2 text-sm">
      <p className="font-medium">{options.length > 1 ? pickerLayoutCardName(options) + " · Variant picker" : "Opens quantity directly"}</p>
      {options.length > 1 ? <ul className="divide-y divide-border">
        {options.map((item) => <li key={item.id} className={"py-2 " + (item.id === draft.id ? "font-semibold" : "")}>{item.card_by ? pickerVariantLabel(item.card_by, item) : item.brand || item.name}</li>)}
      </ul> : <p>{draft.card_by ? pickerVariantLabel(draft.card_by, draft) : draft.name}</p>}
    </div>
  </aside>;
}

export function AppearancePreview({ draft, products, layout, groupColor }: Props) {
  const [state, setState] = useState<"Available" | "In draft" | "Out of stock">("Available");
  const options = groupOptions(products).find((card) => card.some((item) => item.id === draft.id)) ?? [draft];
  const { name, appearance, override } = cardInfo(options, layout, groupColor);
  const unavailable = state === "Out of stock";
  return <aside aria-label="Picker appearance preview" className={surface}>
    <h2 className="font-semibold">Picker appearance preview</h2>
    <div className="flex flex-wrap gap-1 text-sm" role="group" aria-label="Preview state">
      {(["Available", "In draft", "Out of stock"] as const).map((value) => <button type="button" key={value}
        aria-pressed={value === state} className={"min-h-10 rounded-md border px-2 " + (value === state ? selected : "border-border")}
        onClick={() => setState(value)}>{value}</button>)}
    </div>
    <div className={styles.sheetCell} data-stock={unavailable ? "unavailable" : "available"}
      data-picked={state === "In draft"} data-tile-color={appearance.color || undefined}>
      <PickerTileDetails label={name} bigLabel={appearance.label} brand={options.length === 1 ? draft.brand ?? undefined : undefined}
        status={unavailable ? state : options.length > 1 ? options.length + " choices available" : formatStockQuantity(draft, 8, draft.unit) + " available"}
        draft={state === "In draft" ? formatStockQuantity(draft, 1, draft.unit) : undefined} />
    </div>
    {options.length > 1 && <p className="text-sm">Shared tile · {override ? "Saved card appearance" : groupColor ? "Product group color" : "Default color"}</p>}
  </aside>;
}
