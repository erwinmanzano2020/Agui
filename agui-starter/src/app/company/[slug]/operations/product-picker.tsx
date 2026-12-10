"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { describeAvailable, showQuantities, type StockAvailability, type StockLine } from "./station-quantity";
import { StationSearchKeyboard, useStationScreen } from "./station-input";
import type { PickerProduct } from "./types";
import { pickerCardLabel } from "./catalog-guide";
import styles from "./station-frame.module.css";

const pinLimit = 3;

function riceSize(label: string) {
  const weight = label.trim().match(/^(\d+(?:\.\d+)?)\s*kg$/i);
  if (weight) return { label: `${weight[1]} kg`, order: Number(weight[1]) };
  if (/^loose(?:\s|$)/i.test(label.trim())) return { label: "Loose", order: -1 };
}

function riceHeadingSize(title: string) {
  const size = title.match(/^rice(?:\s*[·–-]\s*|\s+)(.+)$/i)?.[1];
  return size ? riceSize(size) : undefined;
}

function isRiceGroup(item: PickerProduct) {
  return item.section.trim().toLowerCase() === "rice" || Boolean(riceHeadingSize(item.section));
}

export function ProductPicker({ products, lines, stock, onSelect, query, setQuery, compact }: {
  products: PickerProduct[];
  lines: StockLine[];
  stock?: StockAvailability;
  onSelect: (products: PickerProduct[]) => void;
  query: string;
  setQuery: (value: string) => void;
  compact?: { workspace: string; headingId: string; action?: ReactNode };
}) {
  const [category, setCategory] = useState("");
  const [riceOnly, setRiceOnly] = useState(false);
  const [department, setDepartment] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [pins, setPins] = useState<string[] | null>(null);
  const [inStockOnly, setInStockOnly] = useState(false);
  const stationScreen = useStationScreen();
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const departments = [...new Set(products.flatMap((item) => item.department ? [item.department] : []))].sort();
  const allCategories = [...new Set(products.map((item) => item.category))].sort();
  const categories = [...new Set(products.filter((item) => !department || item.department === department)
    .map((item) => item.category))].sort();
  const showRiceShortcut = !categories.some((value) => value.toLowerCase() === "rice") &&
    products.some((item) => (!department || item.department === department) && isRiceGroup(item));
  const storageKey = compact ? `agui:picker-pins:${compact.workspace}` : null;
  useEffect(() => {
    if (!storageKey) return;
    try {
      const saved: unknown = JSON.parse(window.localStorage.getItem(storageKey) ?? "null");
      if (Array.isArray(saved)) setPins([...new Set(saved.filter((value): value is string => typeof value === "string"))].slice(0, pinLimit));
    } catch { /* The picker can still use catalog defaults when storage is unavailable. */ }
  }, [storageKey]);
  const pinned = (pins ?? allCategories.slice(0, pinLimit)).filter((value) => allCategories.includes(value));
  const pinnedVisible = pinned.filter((value) => categories.includes(value));
  const chooseCategory = (value: string) => {
    setRiceOnly(false);
    setCategory(value);
    if (list.current) list.current.scrollTop = 0;
  };
  const searchProducts = (value: string) => {
    setQuery(value);
    if (list.current) list.current.scrollTop = 0;
  };
  const categoryButton = (value: string) => <button type="button" key={value} aria-pressed={!riceOnly && category === value}
    className={compact ? styles.categoryChip + " hq-choice" : "hq-choice min-h-11 shrink-0 rounded-lg border border-border px-3 text-sm font-medium"}
    onClick={() => chooseCategory(value)}>{value || "All products"}</button>;
  const riceShortcut = showRiceShortcut && <button type="button" className={styles.categoryChip + " hq-choice"}
    aria-pressed={riceOnly} onClick={() => { chooseCategory(""); setRiceOnly(true); }}>Rice</button>;
  const selected = new Map(lines.map((line) => [line.product.id, showQuantities(line)]));
  const words = query.trim().toLowerCase().split(/\s+/);
  const sections = new Map<string, { key: string; title: string; order: number; products: PickerProduct[] }>();
  for (const item of products) {
    if (department && item.department !== department) continue;
    if (category && item.category !== category) continue;
    if (riceOnly && !isRiceGroup(item)) continue;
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
  const ordered = [...sections.values()]
    .map((section) => ({
      ...section,
      choices: groupOptions(section.products).filter((options) =>
        !compact || !stock || !inStockOnly || options.some((item) => Number(stock.get(item.id)?.quantity) > 0)),
    }))
    .filter((section) => section.choices.length)
    .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title) || a.key.localeCompare(b.key));
  const riceJumps = new Map<string, { label: string; order: number; target: string }>();
  if (riceOnly || category.toLowerCase() === "rice") {
    ordered.forEach(({ title, choices }, index) => {
      const headingSize = riceHeadingSize(title);
      if (headingSize) {
        if (!riceJumps.has(headingSize.label)) {
          riceJumps.set(headingSize.label, { ...headingSize, target: `${id}-${index}` });
        }
        return;
      }
      choices.forEach(([item], choiceIndex) => {
        if (item.card_by !== "pack") return;
        const size = riceSize(pickerCardLabel("pack", title, item));
        if (size && !riceJumps.has(size.label)) {
          riceJumps.set(size.label, { ...size, target: `${id}-${index}-${choiceIndex}` });
        }
      });
    });
  }

  function jumpTo(targetId: string) {
    const target = document.getElementById(targetId);
    const scroller = list.current;
    if (!target || !scroller?.contains(target)) return;
    if (scroller.scrollHeight > scroller.clientHeight) {
      scroller.scrollTop += target.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    } else {
      const bounds = target.getBoundingClientRect();
      if (bounds.top < 0 || bounds.bottom > window.innerHeight) target.scrollIntoView({ block: "nearest" });
    }
    target.focus({ preventScroll: true });
  }
  const departmentFilter = (
    <select aria-label="Department" value={department}
      className={compact ? styles.department + " rounded-lg border border-border bg-[hsl(var(--bg-hsl))] px-2 text-sm" :
        "min-h-10 rounded-lg border border-border bg-[hsl(var(--bg-hsl))] px-2 text-sm"}
      onChange={(event) => { setDepartment(event.target.value); chooseCategory(""); }}>
      <option value="">All departments</option>
      {departments.map((value) => <option key={value} value={value}>{value}</option>)}
    </select>
  );

  return (
    <>
      <div className={compact ? styles.pickerToolbar : "flex flex-wrap gap-2"}>
        {compact && <h2 id={compact.headingId} className="shrink-0 text-lg font-semibold">Pick products</h2>}
        <input type="search" inputMode={stationScreen ? "none" : "search"} aria-label="Search products" value={query}
          onClick={() => { if (stationScreen) setSearchOpen(true); }}
          onChange={(event) => searchProducts(event.target.value)} placeholder="Search name, brand, or size"
          className="min-w-0 flex-1 rounded-lg border border-border bg-[hsl(var(--bg-hsl))] px-3 py-2.5 text-base" />
        {stationScreen && <button type="button" aria-label="Search keyboard" title="Search keyboard"
          className="grid size-11 shrink-0 place-items-center rounded-lg border border-border"
          onClick={() => setSearchOpen(true)}>
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
            <rect x="2" y="5" width="20" height="14" rx="2" />
            <path d="M6 9h1m3 0h1m3 0h1m3 0h.1M6 13h1m3 0h1m3 0h1m3 0h.1M9 16h6" />
          </svg>
        </button>}
        {compact && departments.length > 1 && departmentFilter}
        {compact?.action}
      </div>
      {searchOpen && <StationSearchKeyboard query={query} setQuery={searchProducts} onDismiss={() => setSearchOpen(false)} />}
      {!compact && departments.length > 0 && departmentFilter}
      {!compact && (categories.length > 1 || showRiceShortcut) && <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Product groups">
        {["", ...categories].map(categoryButton)}
        {riceShortcut}
      </div>}
      {compact && (
        <div className={styles.pickerFilters}>
          <div className={styles.pinnedToolbar}>
            <div className={styles.categoryRow} role="group" aria-label="Pinned categories">
              {["", ...pinnedVisible].map(categoryButton)}
              {riceShortcut}
            </div>
            {stock && <label className={styles.stockToggle}>
              <input type="checkbox" checked={inStockOnly} onChange={(event) => { setInStockOnly(event.target.checked); if (list.current) list.current.scrollTop = 0; }} />
              In stock only
            </label>}
            {allCategories.length > pinLimit && <details className={styles.pinMenu}>
              <summary className={styles.categoryChip}>Edit pins</summary>
              <fieldset className={styles.pinOptions}>
                <legend className="px-1 text-sm font-semibold">Pin up to {pinLimit} categories</legend>
                {allCategories.map((value) => <label key={value} className="flex min-h-11 items-center gap-2">
                  <input type="checkbox" checked={pinned.includes(value)}
                    disabled={pinned.length >= pinLimit && !pinned.includes(value)}
                    onChange={(event) => {
                      const next = event.target.checked ? [...pinned, value] : pinned.filter((pin) => pin !== value);
                      setPins(next);
                      try { if (storageKey) window.localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Pins still apply in this session. */ }
                    }} />
                  {value}
                </label>)}
              </fieldset>
            </details>}
          </div>
          {categories.some((value) => !pinnedVisible.includes(value)) &&
            <div className={styles.categoryRow} role="group" aria-label="More categories">
              {categories.filter((value) => !pinnedVisible.includes(value)).map(categoryButton)}
            </div>}
        </div>
      )}
      {riceJumps.size > 0 && <div className={styles.riceJumps} role="group" aria-label="Jump to rice size">
        <span className="shrink-0 font-semibold">Rice sizes</span>
        {[...riceJumps.values()].sort((a, b) => b.order - a.order).map(({ label, target }) =>
          <button type="button" key={label} aria-controls={target} className={styles.riceJump}
            onClick={() => jumpTo(target)}>{label}</button>)}
      </div>}
      <div ref={list} className={styles.list + (compact ? " " + styles.productSheet : " space-y-4 p-1")} aria-label="Product list" role="region" tabIndex={0}>
        {ordered.length === 0 && (products.length > 0 ? (
          <div className="space-y-2 py-3">
            <p role="status">{compact && stock && inStockOnly
              ? "No in-stock products match. Turn off In stock only to see unavailable items."
              : "No products match your search or category."}</p>
            <button type="button" className="min-h-11 underline" onClick={() => { setQuery(""); chooseCategory(""); setDepartment(""); setInStockOnly(false); }}>Clear filters</button>
          </div>
        ) : <p role="status" className="py-3">No products in this catalog yet.</p>)}
        {ordered.map(({ key, title, products: items, choices }, index) => (
          <section key={key} aria-labelledby={`${id}-${index}`} className={compact
            ? [styles.sheetGroup, choices.length > 2 && styles.sheetGroupWide].filter(Boolean).join(" ")
            : "space-y-2"}>
            <h3 id={`${id}-${index}`} tabIndex={-1} className={compact ? styles.sheetHeading : "font-semibold"}>
              {riceHeadingSize(title) ? <>Rice <span className={styles.groupSize}>{riceHeadingSize(title)?.label}</span></> : title}
            </h3>
            <div className={compact ? styles.sheetCells : "grid grid-cols-2 gap-2 sm:grid-cols-3"}>
              {choices.map((options, choiceIndex) => {
                const item = options[0];
                const grouped = options.length > 1;
                const cardMode = item.group_id ? item.card_by : null;
                const choice = cardMode ? "variant" : "brand";
                const draftCount = options.filter((option) => selected.has(option.id)).length;
                const availableCount = stock ? options.filter((option) => Number(stock.get(option.id)?.quantity) > 0).length : options.length;
                const unavailable = availableCount === 0;
                const showSku = item.sku && (query.trim() && item.sku.toLowerCase().includes(query.trim().toLowerCase()) ||
                  items.some((other) => other.id !== item.id && other.name === item.name && other.caption === item.caption));
                const label = cardMode ? pickerCardLabel(cardMode, item.section, item) : grouped ? item.caption : item.name;
                const context = grouped ? (unavailable ? "Out of stock" : `${options.length} ${choice}s`)
                  : stock ? describeAvailable(item, stock) : item.caption || item.unit;
                const draft = draftCount > 0 ? grouped ? `${draftCount} ${choice}${draftCount === 1 ? "" : "s"} added`
                  : selected.get(item.id) : undefined;
                const groupName = title.split(" · ", 1)[0];
                const repeatedGroup = ` ${groupName}`;
                const shortLabel = !cardMode && !grouped && item.name.toLowerCase().endsWith(repeatedGroup.toLowerCase())
                  ? item.name.slice(0, -repeatedGroup.length) : label;
                const packHeading = cardMode === "pack" ? label : title.split(" · ").at(-1);
                const compactContext = grouped && stock && !unavailable ? `${availableCount} of ${options.length} in stock`
                  : !grouped && !stock && packHeading && item.caption?.toLowerCase().startsWith(`${packHeading.toLowerCase()} `)
                    ? item.caption.slice(packHeading.length).trim() : context;
                const tileId = `${id}-${index}-${choiceIndex}`;
                if (compact) return <button type="button" key={item.id} id={tileId} disabled={unavailable}
                  data-stock={stock ? (unavailable ? "unavailable" : "available") : undefined}
                  aria-pressed={draftCount > 0} onClick={() => onSelect(options)}
                  title={[item.name, showSku ? item.sku : item.caption, stock && compactContext, draft].filter(Boolean).join(" · ")} className={styles.sheetCell}>
                  <span className={styles.sheetLine}>
                    <span className={styles.sheetLabel}>{shortLabel}</span>
                    {!unavailable && <span aria-hidden="true">{draft ? "✓" : "+"}</span>}
                  </span>
                  <span className={styles.sheetLine + " text-sm"}>
                    <span className={styles.sheetLabel}>{[!grouped && showSku && item.sku, compactContext].filter(Boolean).join(" · ")}</span>
                    {draft && <span className={styles.sheetPicked}>{draft}</span>}
                  </span>
                </button>;
                return (
                  <button type="button" key={item.id} id={tileId} disabled={unavailable}
                    aria-pressed={draftCount > 0} onClick={() => onSelect(options)}
                    className={styles.productTile + " hq-choice min-h-16 min-w-0 rounded-xl border border-border bg-[hsl(var(--bg-hsl))] p-3 text-left hover:border-current focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"}>
                    <span className="flex items-start justify-between gap-2 font-semibold">
                      <span className="min-w-0 break-words">{label}</span>
                      {!unavailable && draftCount === 0 && <span aria-hidden="true">+</span>}
                    </span>
                    <span className="block break-words text-sm">{context}</span>
                    {!grouped && showSku && <span className="block break-all text-xs">{item.sku}</span>}
                    {draft && <span className="mt-1 block text-sm font-semibold"><span aria-hidden="true">✓ </span>{draft}</span>}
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
