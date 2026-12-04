"use client";

import { useId, useRef, useState } from "react";
import { describeAvailable, showQuantities, type StockAvailability, type StockLine } from "./station-quantity";
import { StationSearchKeyboard, useStationScreen } from "./station-input";
import type { PickerProduct } from "./types";
import { pickerCardLabel } from "./catalog-guide";
import styles from "./station-frame.module.css";

export function ProductPicker({ products, lines, stock, onSelect, query, setQuery }: {
  products: PickerProduct[];
  lines: StockLine[];
  stock?: StockAvailability;
  onSelect: (products: PickerProduct[]) => void;
  query: string;
  setQuery: (value: string) => void;
}) {
  const [category, setCategory] = useState("");
  const [department, setDepartment] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const stationScreen = useStationScreen();
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const departments = [...new Set(products.flatMap((item) => item.department ? [item.department] : []))].sort();
  const categories = [...new Set(products.filter((item) => !department || item.department === department)
    .map((item) => item.category))].sort();
  const selected = new Map(lines.map((line) => [line.product.id, showQuantities(line)]));
  const words = query.trim().toLowerCase().split(/\s+/);
  const sections = new Map<string, { key: string; title: string; order: number; products: PickerProduct[] }>();
  for (const item of products) {
    if (department && item.department !== department) continue;
    if (category && item.category !== category) continue;
    const search = [item.name, item.brand, item.caption, item.category, item.section, item.department,
      item.form, item.pack_format, item.pack_size, item.pack_unit, item.sku].join(" ").toLowerCase();
    const tokens = search.split(/[^\p{L}\p{N}]+/u);
    if (!words.every((word) => word.length === 1 ? tokens.includes(word) : search.includes(word))) continue;
    const key = item.group_id || JSON.stringify([item.category, item.section]);
    const section = sections.get(key) ?? { key, title: item.section, order: item.section_order, products: [] };
    section.order = Math.min(section.order, item.section_order);
    section.products.push(item);
    sections.set(key, section);
  }
  const ordered = [...sections.values()].sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <input type="search" inputMode={stationScreen ? "none" : "search"} aria-label="Search products" value={query}
          onClick={() => { if (stationScreen) setSearchOpen(true); }}
          onChange={(event) => setQuery(event.target.value)} placeholder="Search name, brand, or size"
          className="min-w-0 flex-1 rounded-lg border border-border bg-[hsl(var(--bg-hsl))] px-3 py-2.5 text-base" />
        {stationScreen && <button type="button" aria-label="Search keyboard" title="Search keyboard"
          className="grid size-11 shrink-0 place-items-center rounded-lg border border-border"
          onClick={() => setSearchOpen(true)}>
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
            <rect x="2" y="5" width="20" height="14" rx="2" />
            <path d="M6 9h1m3 0h1m3 0h1m3 0h.1M6 13h1m3 0h1m3 0h1m3 0h.1M9 16h6" />
          </svg>
        </button>}
      </div>
      {searchOpen && <StationSearchKeyboard query={query} setQuery={setQuery} onDismiss={() => setSearchOpen(false)} />}
      {departments.length > 0 && <select aria-label="Department" value={department}
        className="min-h-10 rounded-lg border border-border bg-[hsl(var(--bg-hsl))] px-2 text-sm"
        onChange={(event) => { setDepartment(event.target.value); setCategory(""); if (list.current) list.current.scrollTop = 0; }}>
        <option value="">All departments</option>
        {departments.map((value) => <option key={value} value={value}>{value}</option>)}
      </select>}
      {categories.length > 1 && <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Product groups">
        {["", ...categories].map((group) => <button type="button" key={group} aria-pressed={category === group}
          className="hq-choice min-h-11 shrink-0 rounded-lg border border-border px-3 text-sm font-medium"
          onClick={() => { setCategory(group); if (list.current) list.current.scrollTop = 0; }}>{group || "All products"}</button>)}
      </div>}
      <div ref={list} className={styles.list + " space-y-4 p-1"} aria-label="Product list" role="region" tabIndex={0}>
        {ordered.length === 0 && (products.length > 0 ? (
          <div className="space-y-2 py-3">
            <p role="status">No products match your search or category.</p>
            <button type="button" className="min-h-11 underline" onClick={() => { setQuery(""); setCategory(""); setDepartment(""); }}>Clear filters</button>
          </div>
        ) : <p role="status" className="py-3">No products in this catalog yet.</p>)}
        {ordered.map(({ key, title, products: items }, index) => (
          <section key={key} aria-labelledby={`${id}-${index}`} className="space-y-2">
            <h3 id={`${id}-${index}`} className="font-semibold">{title}</h3>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {groupOptions(items).map((options) => {
                const item = options[0];
                const grouped = options.length > 1;
                const cardMode = item.group_id ? item.card_by : null;
                const choice = cardMode ? "variant" : "brand";
                const draftCount = options.filter((option) => selected.has(option.id)).length;
                const unavailable = Boolean(stock && options.every((option) => !(Number(stock.get(option.id)?.quantity) > 0)));
                const showSku = item.sku && (query.trim() && item.sku.toLowerCase().includes(query.trim().toLowerCase()) ||
                  items.some((other) => other.id !== item.id && other.name === item.name && other.caption === item.caption));
                return (
                  <button type="button" key={item.id} disabled={unavailable}
                    aria-pressed={draftCount > 0} onClick={() => onSelect(options)}
                    className={styles.productTile + " hq-choice min-h-16 min-w-0 rounded-xl border border-border bg-[hsl(var(--bg-hsl))] p-3 text-left hover:border-current focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"}>
                    <span className="flex items-start justify-between gap-2 font-semibold">
                      <span className="min-w-0 break-words">{cardMode ? pickerCardLabel(cardMode, item.section, item)
                        : grouped ? item.caption : item.name}</span>
                      {!unavailable && draftCount === 0 && <span aria-hidden="true">+</span>}
                    </span>
                    <span className="block break-words text-sm">{grouped
                      ? (unavailable ? "Out of stock" : `${options.length} ${choice}s`)
                      : stock ? describeAvailable(item, stock) : item.caption || item.unit}</span>
                    {!grouped && showSku && <span className="block break-all text-xs">{item.sku}</span>}
                    {draftCount > 0 && <span className="mt-1 block text-sm font-semibold">
                      <span aria-hidden="true">✓ </span>
                      {grouped ? `${draftCount} ${choice}${draftCount === 1 ? "" : "s"} added` : selected.get(item.id)}
                    </span>}
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}

function groupOptions(items: PickerProduct[]) {
  const cardMode = items[0]?.card_by;
  const groups = new Map<string, PickerProduct[]>();
  for (const item of items) {
    const key = cardMode ? pickerCardLabel(cardMode,item.section,item).toLowerCase()
      : item.brand && item.caption ? JSON.stringify([item.caption, item.unit]) : item.id;
    const options = groups.get(key) ?? [];
    options.push(item);
    groups.set(key, options);
  }
  if (cardMode === "pack") {
    return [...groups.values()].sort(([a], [b]) => {
      const weight = (p: PickerProduct) => (p.pack_size ?? -1) * (p.pack_unit?.toLowerCase() === "kg" ? 1000 : 1);
      return weight(b) - weight(a);
    });
  }
  if (cardMode) return [...groups.values()];
  return [...groups.values()].flatMap((options) =>
    new Set(options.map((item) => item.brand)).size === options.length ? [options] : options.map((item) => [item]));
}
