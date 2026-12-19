"use client";

import { PickerCategories } from "./picker-categories";
import { StationFrame } from "./station-frame";
import { StationDialog } from "./station-dialog";
import { useRouter } from "next/navigation";
import type { PickerGroupLayout, PickerGroupOrder, PickerLayout } from "@/lib/operations-picker-layout.types";
import { useCallback, useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { describeAvailable, showQuantities, type StockAvailability, type StockLine } from "./station-quantity";
import { StationProductSearch } from "./station-input";
import type { PickerProduct } from "./types";
import { pickerCardLabel } from "./catalog-guide";
import styles from "./station-frame.module.css";
import { eggPickerSize } from "./picker-appearance";
import { PickerGroupOrderEditor } from "./picker-group-order-editor";
import { PickerLayoutEditor } from "./picker-layout-editor";
import { pickerLayoutAppearance, pickerLayoutCardKey, pickerLayoutGroupKey } from "./picker-layout";
import { stationSecondary } from "./station-controls";
import { PickerTileDetails } from "./picker-tile-details";

import { collectPickerSections, isRiceGroup, orderedPickerSections, pinLimit, readPickerPins, riceHeadingSize, riceSize } from "./picker-display";

export function ProductPicker({ products, lines, stock, onSelect, query, setQuery, compact }: {
  products: PickerProduct[];
  lines: StockLine[];
  stock?: StockAvailability;
  onSelect: (products: PickerProduct[]) => void;
  query: string;
  setQuery: (value: string) => void;
  compact?: {
    workspace: string;
    headingId: string;
    action?: ReactNode;
    layout?: PickerLayout;
    frame: Pick<ComponentProps<typeof StationFrame>, "home" | "onHome" | "title">;
    receipt: ReactNode;
    emptyPicker?: ReactNode;
  };
}) {
  const router = useRouter();
  const [editingLayout, setEditingLayout] = useState(false);
  const [editingGroups, setEditingGroups] = useState(false);
  const [localGroupOrder, setLocalGroupOrder] = useState<PickerGroupOrder>();
  const [editingCard, setEditingCard] = useState<{ group: string; card: string } | null>(null);
  const [localLayouts, setLocalLayouts] = useState<Record<string, PickerGroupLayout>>({});
  const canEditLayout = Boolean(compact?.layout?.can_edit);
  const [category, setCategory] = useState("");
  const [activeGroup, setActiveGroup] = useState("");
  const jumpPosition = useRef<number | null>(null);
  const groupIndex = useRef<HTMLDivElement>(null);
  const [riceOnly, setRiceOnly] = useState(false);
  const [department, setDepartment] = useState("");
  const [pinEditorOpen, setPinEditorOpen] = useState(false);
  const [pins, setPins] = useState<string[] | null>(null);
  const defaultInStockOnly = Boolean(compact && stock);
  const [inStockOnly, setInStockOnly] = useState(defaultInStockOnly);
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
      const saved = readPickerPins(storageKey);
      if (saved) setPins(saved);
    } catch { /* The picker can still use catalog defaults when storage is unavailable. */ }
  }, [storageKey]);
  const pinned = (pins ?? allCategories.slice(0, pinLimit)).filter((value) => allCategories.includes(value));
  const pinnedVisible = pinned.filter((value) => categories.includes(value));
  const resetGroupPosition = useCallback(() => {
    jumpPosition.current = null;
    setActiveGroup("");
    if (list.current) list.current.scrollTop = 0;
  }, []);
  function chooseStockFilter(onlyAvailable: boolean) {
    setInStockOnly(onlyAvailable);
    resetGroupPosition();
  }
  const chooseCategory = (value: string) => {
    setRiceOnly(false);
    setCategory(value);
    resetGroupPosition();
  };
  useEffect(() => {
    resetGroupPosition();
  }, [query, resetGroupPosition]);
  const categoryButton = (value: string) => <button type="button" key={value} aria-pressed={!riceOnly && category === value}
    className={compact ? styles.categoryChip + " hq-choice" : "hq-choice min-h-11 shrink-0 rounded-lg border border-border px-3 text-sm font-medium"}
    onClick={() => chooseCategory(value)}>{value || "All products"}</button>;
  const riceShortcut = showRiceShortcut && <button type="button" className={styles.categoryChip + " hq-choice"}
    aria-pressed={riceOnly} onClick={() => { chooseCategory(""); setRiceOnly(true); }}>Rice</button>;
  const selected = new Map(lines.map((line) => [line.product.id, showQuantities(line)]));
  const layoutCards = new Map<string, { group: string; key: string; options: PickerProduct[]; appearance: { label: string; color: string } }>();
  const layoutGroups = compact ? orderedPickerSections(collectPickerSections(products, ""), () => true).map((section) => {
    const key = pickerLayoutGroupKey(section.key, section.products[0]);
    const incoming = compact.layout?.groups[key];
    const local = localLayouts[key];
    const saved = local && local.revision > (incoming?.revision ?? 0) ? local : incoming;
    const cardSettings = new Map(saved?.cards.map((card, position) => [card.key, { ...card, position }]));
    const color = compact.layout?.group_colors?.[key];
    if (/^eggs?$/i.test(section.title.trim())) {
      section.choices.sort(([a], [b]) => eggPickerSize([a.form, a.caption, a.name]).rank - eggPickerSize([b.form, b.caption, b.name]).rank);
    }
    const positionOf = (options: PickerProduct[]) => cardSettings.get(pickerLayoutCardKey(options))?.position ?? Number.MAX_SAFE_INTEGER;
    section.choices.sort((a, b) => positionOf(a) - positionOf(b));
    for (const options of section.choices) {
      const cardKey = pickerLayoutCardKey(options);
      const appearance = pickerLayoutAppearance(section.title, options, cardSettings.get(cardKey)?.appearance, color);
      for (const option of options) layoutCards.set(option.id, { group: key, key: cardKey, options, appearance });
    }
    return { ...section, saved, key, color };
  }) : [];
  const incomingOrder = compact?.layout?.group_order;
  const groupOrder = localGroupOrder && localGroupOrder.revision > (incomingOrder?.revision ?? 0) ? localGroupOrder : incomingOrder;
  const groupPositions = new Map(groupOrder?.keys.map((key, position) => [key, position]));
  const groupPosition = (key: string) => groupPositions.get(key) ?? Number.MAX_SAFE_INTEGER;
  layoutGroups.sort((a, b) => groupPosition(a.key) - groupPosition(b.key));
  const filteredProducts = products.filter((item) => (!department || item.department === department) &&
    (!category || item.category === category) && (!riceOnly || isRiceGroup(item)));
  const sections = collectPickerSections(filteredProducts.map((item) => {
    const label = layoutCards.get(item.id)?.appearance.label;
    return label ? { ...item, tile_label: label } : item;
  }), query);
  const matchingProducts = new Set([...sections.values()].flatMap((section) => section.products.map(({ id }) => id)));
  const ordered = compact ? layoutGroups.map((section) => ({ ...section,
    choices: section.choices.map((options) => options.filter(({ id }) => matchingProducts.has(id)))
      .filter((options) => options.length && (editingLayout || !stock || !inStockOnly ||
        options.some((item) => Number(stock.get(item.id)?.quantity) > 0))),
  })).filter((section) => section.choices.length) : orderedPickerSections(sections, () => true);
  const repeatedTitles = new Set<string>();
  const seenTitles = new Set<string>();
  for (const { title } of ordered) {
    if (seenTitles.has(title)) repeatedTitles.add(title);
    seenTitles.add(title);
  }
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

  const visibleGroup = ordered.some(({ key }) => key === activeGroup) ? activeGroup : ordered[0]?.key;

  useEffect(() => {
    const rail = groupIndex.current;
    const current = rail?.querySelector<HTMLElement>('[aria-current="location"]');
    if (!rail || !current || !rail.clientHeight) return;
    const bounds = rail.getBoundingClientRect();
    const item = current.getBoundingClientRect();
    if (item.top < bounds.top) rail.scrollTop += item.top - bounds.top;
    else if (item.bottom > bounds.bottom) rail.scrollTop += item.bottom - bounds.bottom;
  }, [visibleGroup]);

  function followScroll(scroller: HTMLDivElement) {
    if (!compact || Math.abs(scroller.scrollTop - (jumpPosition.current ?? -2)) < 1) return;
    jumpPosition.current = null;
    const headings = Array.from(scroller.querySelectorAll<HTMLElement>("[data-picker-group]"));
    if (!headings.length) return;
    const readingLine = scroller.getBoundingClientRect().top + scroller.clientHeight * 0.25 + 1;
    let current = headings[0];
    for (const heading of headings) {
      if (heading.getBoundingClientRect().top > readingLine) break;
      current = heading;
    }
    if (scroller.scrollTop > 0 && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 1) {
      current = headings[headings.length - 1];
    }
    setActiveGroup(current.dataset.pickerGroup ?? "");
  }

  function jumpTo(targetId: string, offsetFraction = 0, group?: string) {
    const target = document.getElementById(targetId);
    const scroller = list.current;
    if (!target || !scroller?.contains(target)) return;
    if (scroller.scrollHeight > scroller.clientHeight) {
      const distance = target.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
      scroller.scrollTop += distance - scroller.clientHeight * offsetFraction;
    } else {
      const bounds = target.getBoundingClientRect();
      if (bounds.top < 0 || bounds.bottom > window.innerHeight) target.scrollIntoView({ block: "nearest" });
    }
    if (group !== undefined) {
      jumpPosition.current = scroller.scrollTop;
      setActiveGroup(group);
    } else {
      jumpPosition.current = null;
      followScroll(scroller);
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

  const contents = (
    <>
      {compact
        ? <h2 id={compact.headingId} className="sr-only">Pick products</h2>
        : <StationProductSearch query={query} setQuery={setQuery} />}
      {!compact && departments.length > 0 && departmentFilter}
      {!compact && (categories.length > 1 || showRiceShortcut) && <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Product groups">
        {["", ...categories].map(categoryButton)}
        {riceShortcut}
      </div>}
      {compact && (
        <>
          <PickerCategories>
            {["", ...pinnedVisible].map(categoryButton)}
            {riceShortcut}
            {categories.filter((value) => !pinnedVisible.includes(value)).map(categoryButton)}
          </PickerCategories>
          {(departments.length > 1 || compact.action || canEditLayout || stock) &&
            <div className={styles.pickerFilters}>
              {departments.length > 1 && departmentFilter}
              {stock && <div className={styles.stockModes} role="group" aria-label="Stock visibility">
                <button type="button" aria-pressed={inStockOnly} onClick={() => chooseStockFilter(true)}>In stock</button>
                <button type="button" aria-pressed={!inStockOnly} onClick={() => chooseStockFilter(false)}>All stock</button>
              </div>}
              {compact.action}
              {canEditLayout && layoutGroups.length > 0 && <button type="button" className={stationSecondary}
                onClick={() => setEditingLayout((current) => !current)}>{editingLayout ? "Done editing" : "Edit layout"}</button>}
            </div>}
        </>
      )}
      {editingLayout && canEditLayout && <p className="text-sm font-semibold">Tap a tile to edit its label or color. Drag handles change the order of groups and tiles.</p>}
      {riceJumps.size > 0 && <div className={styles.riceJumps} role="group" aria-label="Jump to rice size">
        <span className="shrink-0 font-semibold">Rice sizes</span>
        {[...riceJumps.values()].sort((a, b) => b.order - a.order).map(({ label, target }) =>
          <button type="button" key={label} aria-controls={target} className={styles.riceJump}
            onClick={() => jumpTo(target)}>{label}</button>)}
      </div>}
      <div ref={list} className={styles.list + (compact ? " " + styles.productSheet : " space-y-4 p-1")} aria-label="Product list" role="region" tabIndex={0} onScroll={(event) => followScroll(event.currentTarget)}>
        {ordered.length === 0 && (products.length > 0 ? (
          <div className="space-y-2 py-3">
            <p role="status">{compact && stock && inStockOnly
              ? "No in-stock products match."
              : "No products match your search or category."}</p>
            {compact && stock && inStockOnly && <button type="button" className={stationSecondary}
              onClick={() => chooseStockFilter(false)}>Show all stock</button>}
            <button type="button" className="ms-2 min-h-11 underline" onClick={() => {
              setQuery(""); chooseCategory(""); setDepartment(""); setInStockOnly(defaultInStockOnly);
            }}>Clear filters</button>
          </div>
        ) : <p role="status" className="py-3">No products in this catalog yet.</p>)}
        {ordered.map(({ key, title, products: items, choices }, index) => (
          <section key={key} aria-labelledby={`${id}-${index}`} className={compact ? styles.sheetGroup : "space-y-2"}>
            <h3 id={`${id}-${index}`} tabIndex={-1} className={compact ? styles.sheetHeading : "font-semibold"} data-picker-group={compact ? key : undefined} data-current={compact && visibleGroup === key}>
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
                  ? item.name.slice(0, -repeatedGroup.length) : label ?? item.name;
                const packHeading = cardMode === "pack" ? label : title.split(" · ").at(-1);
                const compactContext = grouped && !unavailable
                  ? `${availableCount} ${availableCount === 1 ? "choice" : "choices"}${stock ? " available" : ""}`
                  : !grouped && !stock && packHeading && item.caption?.toLowerCase().startsWith(`${packHeading.toLowerCase()} `)
                    ? item.caption.slice(packHeading.length).trim() : context;
                const rowLabel = shortLabel.toLowerCase();
                const brandDetail = item.brand && item.brand.toLowerCase() !== rowLabel ? item.brand : "";
                const rowContext = compactContext.toLowerCase() === rowLabel ? ""
                  : compactContext.toLowerCase().startsWith(rowLabel + " · ") ? compactContext.slice(shortLabel.length + 3)
                  : compactContext;
                const tileId = `${id}-${index}-${choiceIndex}`;
                if (compact) {
                  const layoutCard = layoutCards.get(item.id);
                  const bigLabel = layoutCard?.appearance.label;
                  const tileColor = layoutCard?.appearance.color;
                  const canEditCard = canEditLayout && editingLayout && Boolean(layoutCard);
                  const packSize = item.pack_size && item.pack_unit ? item.pack_size + " " + item.pack_unit : "";
                  const separatePack = bigLabel && !grouped && packSize && !shortLabel.includes(packSize) ? packSize : "";
                  const detail = !grouped && showSku ? (item.sku ?? undefined) : undefined;
                  const picked = grouped ? options.filter((option) => selected.has(option.id)) : [];
                  const pickedVariant = picked.length === 1 ? picked[0] : undefined;
                  const draftLabel = pickedVariant
                    ? [pickedVariant.brand || pickedVariant.form || pickedVariant.name, selected.get(pickedVariant.id)].join(" · ")
                    : grouped && draftCount > 1 ? draftCount + " " + choice + "s" : draft;
                  return <button type="button" key={item.id} id={tileId} disabled={unavailable && !canEditCard}
                  data-stock={unavailable ? "unavailable" : "available"} data-tile-color={tileColor || undefined}
                  aria-pressed={draftCount > 0} aria-haspopup="dialog" onClick={() => {
                    if (canEditCard && layoutCard) setEditingCard({ group: layoutCard.group, card: layoutCard.key });
                    else onSelect(options);
                  }}
                  title={[item.name, showSku ? item.sku : item.caption, stock && compactContext, draft].filter(Boolean).join(" · ")} className={styles.sheetCell}>
                    <PickerTileDetails bigLabel={bigLabel} label={shortLabel} size={separatePack || undefined}
                      brand={!grouped ? brandDetail : undefined} detail={detail} status={rowContext} draft={draftLabel}
                      action={canEditCard ? "Edit card" : undefined} />
                  </button>;
                }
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
  if (!compact) return contents;

  const canPin = allCategories.length > pinLimit;
  return <StationFrame {...compact.frame} className={styles.widePicker} toolbar={{
    search: !compact.emptyPicker && <StationProductSearch query={query} setQuery={setQuery} />,
    options: canPin && <button type="button" className={stationSecondary}
      onClick={(event) => {
        event.currentTarget.closest("details")?.removeAttribute("open");
        setPinEditorOpen(true);
      }}>Pin categories</button>,
  }}>
    <div className={styles.panels}>
      {compact.receipt}
      <section className={styles.panel + " " + styles.picker} aria-labelledby={compact.headingId}>
        {compact.emptyPicker ? <><h2 id={compact.headingId} className="text-lg font-semibold">Pick products</h2>{compact.emptyPicker}</> : contents}
      </section>
      <aside className={styles.panel + " " + styles.groupIndex} aria-label="Jump to group">
        <h2 className="text-lg font-semibold">Jump to group</h2>
        {canEditLayout && editingLayout && <button type="button" className={stationSecondary}
          onClick={() => setEditingGroups(true)}>Reorder groups</button>}
        <div className={styles.list + " " + styles.groupIndexList} ref={groupIndex}>
          {ordered.map(({ key, title, products: items }, index) => {
              const target = id + "-" + index;
              const context = repeatedTitles.has(title) && items[0]
                ? [items[0].department, items[0].category].filter(Boolean).join(" · ") : "";
              return <button type="button" key={key} aria-controls={target} aria-current={visibleGroup === key ? "location" : undefined}
                onClick={() => jumpTo(target, 0.25, key)}>
                <span>{title}{context && <small>{context}</small>}</span>
              </button>;
            })}
        </div>
        {ordered.length === 0 && <p className="text-sm text-muted-foreground">{compact.emptyPicker ? "No stock to send" : "No matching groups"}</p>}
      </aside>
    </div>
    {canPin && pinEditorOpen && <StationDialog title="Pin categories" onDismiss={() => setPinEditorOpen(false)}>
      <fieldset>
        <legend className="font-semibold">Pin up to {pinLimit} categories</legend>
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
      <button type="button" className={stationSecondary + " mt-3"} onClick={() => setPinEditorOpen(false)}>Done</button>
    </StationDialog>}
    {canEditLayout && editingGroups && <PickerGroupOrderEditor workspace={compact.workspace}
      groups={layoutGroups} revision={groupOrder?.revision ?? 0} onDismiss={() => setEditingGroups(false)}
      onSave={(order) => {
        setLocalGroupOrder(order); setEditingGroups(false); chooseCategory(""); router.refresh();
      }} />}
    {canEditLayout && editingCard && <PickerLayoutEditor workspace={compact.workspace} groups={layoutGroups}
      initialGroup={editingCard.group} initialCard={editingCard.card} onDismiss={() => setEditingCard(null)}
      onSave={(key, layout) => {
        setLocalLayouts((current) => ({ ...current, [key]: layout }));
        setEditingCard(null);
        router.refresh();
      }} />}
  </StationFrame>;
}
