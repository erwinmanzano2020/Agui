"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { pickerCardLabel, pickerVariantLabel } from "@/app/company/[slug]/operations/catalog-guide";
import { collectPickerSections, isRiceGroup, orderedPickerSections, pinLimit, readPickerPins, riceHeadingSize, riceSize } from "@/app/company/[slug]/operations/picker-display";
import { StationDialog, stationControl, stationPrimary, stationSecondary } from "@/app/company/[slug]/operations/station-dialog";
import { StationSearchKeyboard, useStationScreen } from "@/app/company/[slug]/operations/station-input";
import { formatStockQuantity, formatUnitLabel, productUnits } from "@/app/company/[slug]/operations/station-quantity";
import type { PickerProduct } from "@/app/company/[slug]/operations/types";
import type { StationStockForecast, StationStockItem, StationStockQuantity } from "@/lib/db.types";
import { loadDeviceStock, loadDeviceStockItem } from "./actions";

type Snapshot = NonNullable<Awaited<ReturnType<typeof loadDeviceStock>>>;
const timestamp = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });
const forecastDate = new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", timeZone: "UTC" });
const counted = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 2 });
const time = new Intl.DateTimeFormat("en-PH", { timeStyle: "short", timeZone: "Asia/Manila" });
const filtersButton = "hq-choice min-h-12 w-full rounded-lg border border-transparent px-3 py-2 text-left text-base font-medium hover:bg-muted focus-visible:outline";
const stockColumns = "grid grid-cols-[minmax(0,1fr)_minmax(5rem,24%)_minmax(5rem,23%)] items-center gap-3 px-4 lg:grid-cols-[minmax(0,1fr)_minmax(10rem,22%)_minmax(13rem,23%)] lg:px-6";
const coverageText = "text-right text-sm font-medium text-muted-foreground lg:text-base";
const coverageReasons = {
  stock: "Check available stock",
  no_usage: "No stock used recently",
  stale: "Need recent activity",
  history: "Gathering history",
} as const;

function daysRemaining(days: number) {
  return days < 1 ? "Less than 1 day" : "~" + counted.format(days) + (days === 1 ? " day" : " days");
}

function itemCoverage(outlook: StationStockForecast["products"][string] | undefined) {
  if (!outlook) return "—";
  if (outlook.mixed) return coverageReasons.stock;
  if (outlook.coverageReason === "out" || outlook.days === 0 || (outlook.available != null && outlook.available <= 0)) return "0 days";
  if (outlook.days != null) return daysRemaining(outlook.days);
  return outlook.coverageReason ? coverageReasons[outlook.coverageReason] : "Gathering history";
}
const stockViews = [["all", "All Stock"], ["in-stock", "In Stock"], ["attention", "Needs Attention"]] as const;
const panel = "rounded-xl border border-border bg-card";

function stockLabel(product: PickerProduct, amounts: StationStockQuantity[]) {
  return (amounts.length ? amounts : [{ quantity: 0, unit: product.unit }])
    .map(({ quantity, unit }) => formatStockQuantity(product, quantity, unit)).join(" · ");
}

function groupStockLabel(products: PickerProduct[], quantity: number, unit: string) {
  const first = products[0];
  const unitSignature = (product: PickerProduct) =>
    JSON.stringify(productUnits(product).map(({ factor, label }) => [factor ?? 1, formatUnitLabel(label, 1)]));
  if (first) {
    const signature = unitSignature(first);
    if (products.every((product) => unitSignature(product) === signature)) {
      return formatStockQuantity(first, quantity, unit);
    }
  }
  return `${counted.format(quantity)} ${formatUnitLabel(unit, quantity)}`;
}

function StockDetails({ product, available, branch, slug, close }: {
  product: PickerProduct; available: string; branch: string; slug: string; close: () => void;
}) {
  const [detail, setDetail] = useState<StationStockItem | null>();
  const [error, setError] = useState("");
  useEffect(() => {
    let open = true;
    void loadDeviceStockItem(slug, product.id).then((data) => {
      if (open) setDetail(data);
    }).catch(() => {
      if (open) setError("Could not load details. Close and open this item to try again.");
    });
    return () => { open = false; };
  }, [slug, product.id]);

  return <StationDialog title={product.name} subtitle={branch} onDismiss={close}>
    <div className="space-y-4">
      <div className={panel + " bg-[var(--hq-soft)] p-4"}>
        <p>Ready to send</p>
        <strong className="text-2xl tabular-nums">{available}</strong>
      </div>
      {error ? <p role="alert">{error}</p> : detail === undefined ? <p role="status">Loading item details…</p> : !detail
        ? <p role="status">This item is unavailable. Refresh stock and try again.</p> : <>
        <dl className="grid gap-2 sm:grid-cols-2">
          <div className={panel + " p-4"}><dt>For Checking</dt><dd className="font-semibold">{stockLabel(product, detail.checking)}</dd></div>
          <div className={panel + " p-4"}><dt>In Processing</dt><dd className="font-semibold">{stockLabel(product, detail.processing)}</dd></div>
        </dl>
        <div className={panel + " space-y-1 p-4"}>
          <h3 className="font-semibold">Latest Agui movement</h3>
          {detail.latest ? <>
            <p>{detail.latest.label} {formatStockQuantity(product, detail.latest.quantity, detail.latest.unit)}
              {detail.latest.destination ? ` ${detail.latest.label === "Sent" ? "to" : "from"} ${detail.latest.destination}` : ""}</p>
            <time className="text-sm text-muted-foreground" dateTime={detail.latest.at}>{timestamp.format(new Date(detail.latest.at))}</time>
          </> : <p>No item movement recorded in Agui at {branch}.</p>}
        </div>
      </>}
    </div>
  </StationDialog>;
}

export function DeviceStock({ slug, onHome }: { slug: string; onHome: () => void }) {
  const [data, setData] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [category, setCategory] = useState("");
  const [riceOnly, setRiceOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [pins, setPins] = useState<string[] | null>(null);
  const [view, setView] = useState<(typeof stockViews)[number][0]>("all");
  const [keyboard, setKeyboard] = useState(false);
  const [selected, setSelected] = useState<PickerProduct>();
  const list = useRef<HTMLDivElement>(null);
  const stationScreen = useStationScreen();

  const refresh = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    try {
      const snapshot = await loadDeviceStock(slug);
      if (signal?.aborted) return;
      setData(snapshot);
      if (!snapshot) setError("This device needs to be paired again.");
    } catch {
      if (!signal?.aborted) setError("Could not refresh stock. Try again.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [refresh]);

  useEffect(() => {
    try { setPins(readPickerPins(`agui:picker-pins:${slug}`)); } catch { /* Local storage may be disabled. */ }
  }, [slug]);

  const products = data?.products ?? [];
  const balances = new Map<string, StationStockQuantity[]>();
  for (const item of data?.balances ?? []) {
    const amounts = balances.get(item.house_item_id) ?? [];
    amounts.push({ quantity: item.quantity, unit: item.unit });
    balances.set(item.house_item_id, amounts);
  }
  const categoryNames = [...new Set(products.map((item) => item.category))].sort();
  const pinned = (pins ?? categoryNames.slice(0, pinLimit)).filter((name) => categoryNames.includes(name));
  const riceShortcut = !categoryNames.some((name) => name.toLowerCase() === "rice") && products.some(isRiceGroup);
  const forecast = data?.forecast;
  const activeView = view === "attention" && !forecast ? "all" : view;
  const attention = activeView === "attention";
  const productsByGroup = new Map<string, PickerProduct[]>();
  for (const item of products) {
    if (!item.group_id) continue;
    const members = productsByGroup.get(item.group_id) ?? [];
    members.push(item);
    productsByGroup.set(item.group_id, members);
  }
  const duplicateTitles = new Set<string>();
  const titles = new Set<string>();
  for (const [first] of productsByGroup.values()) {
    if (titles.has(first.section)) duplicateTitles.add(first.section);
    titles.add(first.section);
  }
  const departmentsByCategory = new Map<string, Set<string>>();
  for (const { category, department } of products) {
    if (!department) continue;
    const departments = departmentsByCategory.get(category) ?? new Set<string>();
    departments.add(department);
    departmentsByCategory.set(category, departments);
  }
  const visibleSections = orderedPickerSections(collectPickerSections(products.filter((item) => {
    const matches = riceOnly ? isRiceGroup(item) : !category || item.category === category;
    return matches && (activeView !== "in-stock" || balances.get(item.id)?.some((stock) => stock.quantity > 0));
  }), query), () => true);
  const summaryGroups = new Map<string, { title: string; members: PickerProduct[] }>();
  const sections = visibleSections.flatMap((section) => {
    const choices = section.choices.flatMap((choice) => {
      const remaining = choice.filter((item) => {
        if (item.group_id && forecast?.groups?.[item.group_id] && !isRiceGroup(item)) {
          const group = summaryGroups.get(item.group_id) ?? { title: item.section, members: [] };
          group.members.push(item);
          summaryGroups.set(item.group_id, group);
          return false;
        }
        return !attention || forecast?.products[item.id]?.attention;
      });
      return remaining.length ? [remaining] : [];
    });
    return choices.length ? [{ ...section, choices }] : [];
  });
  function riskDate(item: PickerProduct) {
    const outlook = forecast?.products[item.id];
    return (outlook?.available === 0 || outlook?.days === 0 ? forecast?.today : outlook?.shortOn) ?? "9999";
  }
  const grouped = [...summaryGroups].map(([groupId, group]) => {
    const alerts = group.members.filter((item) => forecast?.products[item.id]?.attention)
      .sort((a, b) => riskDate(a).localeCompare(riskDate(b)));
    return { groupId, ...group, alerts };
  }).filter(({ alerts }) => !attention || alerts.length);
  if (attention) grouped.sort((a, b) => riskDate(a.alerts[0]).localeCompare(riskDate(b.alerts[0])));
  const riceJumps = new Map<string, { key: string; order: number }>();
  if (riceOnly || category.toLowerCase() === "rice") {
    for (const [index, section] of sections.entries()) {
      const heading = riceHeadingSize(section.title);
      if (heading) riceJumps.set(heading.label, { key: `stock-group-${index}`, order: heading.order });
      for (const [choiceIndex, [item]] of section.choices.entries()) {
        if (item.card_by !== "pack") continue;
        const pack = riceSize(pickerCardLabel("pack", section.title, item));
        if (pack && !riceJumps.has(pack.label)) riceJumps.set(pack.label, { key: `stock-group-${index}-${choiceIndex}`, order: pack.order });
      }
    }
  }

  function itemStockLabel(item: PickerProduct) {
    const outlook = forecast?.products[item.id];
    if (outlook?.available === null && !balances.has(item.id)) return "Stock unknown";
    if (!outlook?.mixed && outlook?.available != null && outlook.available <= 0) return "Out of stock";
    return stockLabel(item, balances.get(item.id) ?? []);
  }

  function subtotal(items: PickerProduct[]) {
    const first = items[0];
    if (!first) return null;
    const unit = formatUnitLabel(first.unit, 1);
    if (!items.every((item) => formatUnitLabel(item.unit, 1) === unit &&
      item.pack_size === first.pack_size && item.pack_unit === first.pack_unit)) return "See variants";
    const amounts = items.map((item) => forecast?.products[item.id]?.available);
    if (!amounts.every((amount) => typeof amount === "number")) return "Stock unknown";
    const total = amounts.reduce((sum, amount) => sum + amount, 0);
    return total > 0 ? groupStockLabel(items, total, first.unit) : "Out of stock";
  }

  function variantLabel(item: PickerProduct, mode: "brand" | "form" | "variant", peers: PickerProduct[]) {
    if (mode === "brand" && item.form && peers.every((peer) => peer.id === item.id || peer.form !== item.form)) return item.form;
    return mode === "variant" ? item.name : pickerVariantLabel(mode, item);
  }

  function itemRow(item: PickerProduct, label: string) {
    const outlook = forecast?.products[item.id];
    const quantityLabel = itemStockLabel(item);
    const supplyLabel = outlook?.next && [(outlook.next.kind === "delivery" ? "Delivery" : "Batch ready"),
      forecastDate.format(new Date(outlook.next.day))].join(" ");
    return <button type="button" key={item.id} onClick={() => setSelected(item)}
      aria-label={[item.name, quantityLabel, itemCoverage(outlook)].join(", ")}
      className={stockColumns + " min-h-14 w-full border-b border-border/60 py-2.5 text-left hover:bg-muted focus-visible:bg-muted"}>
      <span className="min-w-0 break-words pl-5 text-base font-medium lg:text-lg">{label}</span>
      <strong className="break-words text-right text-base tabular-nums lg:text-lg">{quantityLabel}</strong>
      <span className={coverageText}>
        {itemCoverage(outlook)}
        {supplyLabel && <small className="block text-sm">{supplyLabel}</small>}
      </span>
    </button>;
  }

  function resetList() { if (list.current) list.current.scrollTop = 0; }
  function selectCategory(name: string, onlyRice = false) {
    setCategory(name);
    setRiceOnly(onlyRice);
    resetList();
  }
  function filterQuery(value: string) {
    setQuery(value);
    resetList();
  }
  function categoryButton(name: string) {
    const departments = departmentsByCategory.get(name);
    const department = departments?.size === 1 ? [...departments][0] : undefined;
    return <button type="button" key={name} aria-pressed={!riceOnly && category === name} className={filtersButton}
      onClick={() => selectCategory(name)}>
      <span className="block">{name || "All products"}</span>
      {department && department.toLowerCase() !== name.toLowerCase()
        && <small className="block text-sm text-muted-foreground">{department}</small>}
    </button>;
  }
  function jumpTo(key: string) {
    const target = document.getElementById(key);
    target?.scrollIntoView({ block: "start" });
    target?.focus({ preventScroll: true });
  }

  return <main className="mx-auto flex min-h-dvh w-full max-w-[118rem] flex-col gap-4 p-4 lg:h-dvh lg:px-8 lg:py-5">
    <header className="grid grid-cols-[auto_1fr_auto] items-center gap-3">
      <button type="button" className={stationSecondary} onClick={onHome}>← Home</button>
      <h1 className="text-center text-2xl font-semibold tracking-tight lg:text-4xl">{data ? `Stock at ${data.branch}` : "View Stock"}</h1>
      <button type="button" className={stationSecondary} disabled={loading} onClick={() => void refresh()}>
        {loading ? "Checking stock…" : "Refresh stock"}
      </button>
    </header>
    {error && <p role="alert" className={panel + " p-3"}>{error}{data && " Showing the last loaded stock."}</p>}
    {data ? <>
      <div className={panel + " flex flex-wrap items-center gap-2 p-2.5"}>
        <input className={stationControl + " min-h-12 min-w-48 flex-1 bg-card lg:text-lg"} aria-label="Search stock" type="search"
          inputMode={stationScreen ? "none" : "search"} placeholder="Search product, brand, or size"
          value={query} onChange={(event) => filterQuery(event.target.value)} />
        <button type="button" className={stationSecondary} onClick={() => setKeyboard(true)}>Keyboard</button>
        <div role="group" aria-label="Stock view" className="flex flex-wrap gap-1">
          {stockViews.map(([id, label]) => <button key={id} type="button"
            aria-pressed={activeView === id} disabled={id === "attention" && !forecast}
            className={stationSecondary + " hq-choice min-h-12 px-4 font-semibold"}
            onClick={() => { setView(id); resetList(); }}>{label}</button>)}
        </div>
      </div>
      {riceJumps.size > 0 && <nav aria-label="Jump to rice size" className="flex flex-wrap gap-2">
        {[...riceJumps].sort(([, a], [, b]) => b.order - a.order).map(([label, { key }]) =>
          <button type="button" key={label} className={stationSecondary} onClick={() => jumpTo(key)}>{label}</button>)}
      </nav>}
      <div className="grid min-h-0 flex-1 gap-4 sm:grid-cols-[12rem_minmax(0,1fr)] lg:grid-cols-[14rem_minmax(0,1fr)]">
        <aside aria-label="Stock categories" className={panel + " max-h-[35dvh] space-y-2 overflow-auto p-3 sm:max-h-none"}>
          <h2 className="px-3 pb-1 text-lg font-semibold">Categories</h2>
          <div className="grid gap-1">
            {categoryButton("")}
            {riceShortcut && <button type="button" className={filtersButton} aria-pressed={riceOnly}
              onClick={() => selectCategory("", true)}>Rice</button>}
            {pinned.map(categoryButton)}
          </div>
          {categoryNames.some((name) => !pinned.includes(name)) && <div className="grid gap-1 border-t border-border pt-2">
            {categoryNames.filter((name) => !pinned.includes(name)).map(categoryButton)}
          </div>}
        </aside>
        <section aria-label="Product balances" className={panel + " flex min-h-0 flex-col"}>
          <header className={stockColumns + " rounded-t-xl border-b border-border bg-muted/55 py-4 text-sm font-semibold lg:text-base"}>
            <h2>Product</h2><span className="text-right">Available</span><span className="text-right">Days Left</span>
          </header>
          <div ref={list} className="min-h-0 overflow-auto">
            {grouped.map(({ groupId, title, members, alerts }) => {
              const summary = forecast?.groups?.[groupId];
              const allMembers = productsByGroup.get(groupId) ?? members;
              const urgent = alerts[0];
              const outlook = urgent && forecast?.products[urgent.id];
              const qualifier = duplicateTitles.has(title)
                ? [allMembers[0].department, allMembers[0].category].filter(Boolean).join(" / ") : "";
              const groupQuantity = summary?.totalState === "out" ? "Out of stock"
                : summary?.available != null ? groupStockLabel(allMembers, summary.available, summary.unit)
                  : summary?.totalState === "variants" ? "See variants" : "Stock unknown";
              const groupCoverage = summary?.totalState === "out" ? "0 days"
                : summary?.days != null ? daysRemaining(summary.days)
                  : summary?.substitutes === false || summary?.totalState === "variants" ? "See variants"
                    : summary?.totalState === "unknown" ? "Check available stock" : "Gathering history";
              const alertLabel = alerts.length === 1 ? "1 variant needs attention" : alerts.length + " variants need attention";
              const breakdown = new Map<string, PickerProduct[]>();
              const breakdownLabel = (item: PickerProduct) => summary?.breakdown === "brand" ? item.brand || "Unbranded"
                : summary?.breakdown === "form" ? item.form || "" : "";
              for (const item of members) {
                const label = breakdownLabel(item);
                const items = breakdown.get(label) ?? [];
                items.push(item);
                breakdown.set(label, items);
              }
              return <details key={groupId} open={query.trim() ? true : undefined} className="group border-b border-border/70 last:border-b-0">
                <summary className={stockColumns + " min-h-16 cursor-pointer list-none py-3 hover:bg-muted/40 group-open:bg-[var(--hq-soft)] [&::-webkit-details-marker]:hidden"}>
                  <span className="min-w-0">
                    <span aria-hidden="true" className="mr-2 inline-block group-open:rotate-90">▸</span>
                    <strong className="text-xl">{title}</strong>
                    {qualifier && <span className="ml-2 text-sm text-muted-foreground">{qualifier}</span>}
                    {urgent && summary?.totalState !== "out" && <span className="ml-5 mt-1 block w-fit rounded-md bg-amber-100 px-2 py-1 text-sm font-semibold text-amber-950 dark:bg-amber-950 dark:text-amber-200">
                      {alertLabel}
                    </span>}
                  </span>
                  <strong className="text-right text-lg tabular-nums lg:text-xl">{groupQuantity}</strong>
                  <span className={coverageText}>{groupCoverage}</span>
                </summary>
                {summary?.substitutes === false && <p className="border-b border-border/60 bg-muted/30 px-5 py-2 text-sm text-muted-foreground">
                  Days Left is tracked separately for each variant.
                </p>}
                {urgent && <p className="border-b border-border/60 px-5 py-2 text-sm text-amber-900 dark:text-amber-200">
                  {urgent.name} · {outlook?.available === 0 || outlook?.days === 0 ? "Out of stock" : outlook?.shortOn
                    ? "May run out " + (outlook.shortOn === forecast?.today ? "today" : forecastDate.format(new Date(outlook.shortOn)))
                    : "Check stock or expected arrivals"}
                </p>}
                {[...breakdown].map(([label, items]) => {
                  const peers = allMembers.filter((item) => breakdownLabel(item) === label);
                  return <div key={label}>
                    {label && <h4 className={stockColumns + " border-b border-border bg-muted/40 py-2 font-semibold"}>
                      <span>{label}</span>
                      {peers.length > 1 && <span className="text-right tabular-nums">{subtotal(peers)}</span>}
                    </h4>}
                    {items.map((item) => itemRow(item, variantLabel(item, summary?.breakdown ?? "variant", peers)))}
                  </div>;
                })}
              </details>;
            })}
            {sections.map((section, index) => <section key={section.key}>
              <h3 className="border-b border-border bg-[var(--hq-soft)] px-4 py-2 text-lg font-semibold"
                id={`stock-group-${index}`} tabIndex={-1}>{section.title}</h3>
              {section.choices.map((choice, choiceIndex) => {
                const first = choice[0];
                const subgroup = first.card_by && first.card_by !== "item" ? pickerCardLabel(first.card_by, section.title, first) : "";
                return <div key={first.id}>
                  {subgroup && <h4 className="border-b border-border px-4 py-2 font-semibold"
                    id={`stock-group-${index}-${choiceIndex}`} tabIndex={-1}>{subgroup}</h4>}
                  {choice.map((item) => itemRow(item, item.card_by ? pickerVariantLabel(item.card_by, item) : item.name))}
                </div>;
              })}
            </section>)}
            {!grouped.length && !sections.length && <p role="status" className="p-4">No products match your filters.</p>}
          </div>
        </section>
      </div>
      <p className="text-sm text-muted-foreground">Stock checked at {time.format(new Date(data.checkedAt))}</p>
    </> : loading && <p role="status">Checking current stock…</p>}
    {error && !data && <button type="button" className={stationPrimary + " self-start"} onClick={() => void refresh()}>Try again</button>}
    {keyboard && <StationSearchKeyboard query={query} setQuery={filterQuery} onDismiss={() => setKeyboard(false)} />}
    {selected && data && <StockDetails key={selected.id} product={selected} slug={slug} branch={data.branch}
      available={itemStockLabel(selected)} close={() => setSelected(undefined)} />}
  </main>;
}
