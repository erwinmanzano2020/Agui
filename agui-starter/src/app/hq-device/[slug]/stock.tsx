"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { formSizeLabel, packSizeLabel, stockVariantLabel } from "@/app/company/[slug]/operations/catalog-guide";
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
const stockCell = "px-4 py-2 lg:px-5";
const coverageText = "text-right text-base font-medium text-muted-foreground";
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
  function riskDate(item: PickerProduct) {
    const outlook = forecast?.products[item.id];
    return (outlook?.available === 0 || outlook?.days === 0 ? forecast?.today : outlook?.shortOn) ?? "9999";
  }

  const sections = visibleSections.flatMap((section) => {
    const summary = forecast?.groups?.[section.key];
    const allMembers = section.choices.flat();
    const alerts = allMembers.filter((item) => forecast?.products[item.id]?.attention);
    const keepGroup = summary && !isRiceGroup(allMembers[0]);
    const members = !attention || keepGroup ? allMembers : alerts;
    if (!members.length || (attention && !alerts.length)) return [];
    const firstRisk = alerts.map(riskDate).sort()[0] ?? "9999";
    return [{ ...section, summary, members, firstRisk }];
  });
  if (attention) sections.sort((a, b) => a.firstRisk.localeCompare(b.firstRisk));

  const riceJumps = new Map<string, { productId: string; order: number }>();
  if (riceOnly || category.toLowerCase() === "rice") {
    for (const { title, members } of sections) {
      const heading = riceHeadingSize(title);
      if (heading) riceJumps.set(heading.label, { productId: members[0].id, order: heading.order });
      for (const item of members) {
        if (item.card_by !== "pack" && item.card_by !== "form") continue;
        const pack = riceSize(packSizeLabel(item));
        if (pack && !riceJumps.has(pack.label)) riceJumps.set(pack.label, { productId: item.id, order: pack.order });
      }
    }
  }

  function stockUnknown(item: PickerProduct) {
    return forecast?.products[item.id]?.available === null && !balances.has(item.id);
  }

  function itemStockLabel(item: PickerProduct) {
    const outlook = forecast?.products[item.id];
    if (stockUnknown(item)) return "Stock unknown";
    if (!outlook?.mixed && outlook?.available != null && outlook.available <= 0) return "Out of stock";
    return stockLabel(item, balances.get(item.id) ?? []);
  }

  function itemRow(item: PickerProduct, startOfGroup: boolean, groupCell: ReactNode, formCell: ReactNode, showDetail: boolean) {
    const outlook = forecast?.products[item.id];
    const available = itemStockLabel(item);
    const variantDetail = showDetail ? stockVariantLabel(item, !stockUnknown(item) && available !== "Out of stock") : "";
    const days = itemCoverage(outlook);
    const shortage = outlook?.shortOn && available !== "Out of stock"
      ? "May run out " + (outlook.shortOn === forecast?.today ? "today" : forecastDate.format(new Date(outlook.shortOn)))
      : "";
    const supply = outlook?.next && [(outlook.next.kind === "delivery" ? "Delivery" : "Batch ready"),
      forecastDate.format(new Date(outlook.next.day))].join(" ");

    const cell = stockCell + " border-b border-border/60 group-hover/variant:bg-[var(--hq-soft)] group-focus-within/variant:bg-[var(--hq-soft)]"
      + (startOfGroup ? " border-t-2 border-t-border" : "");

    return <tr key={item.id} className="group/variant h-16 cursor-pointer" onClick={() => setSelected(item)}>
      {groupCell}
      {formCell}
      <td className={cell + " border-r border-border/60 text-base wrap-anywhere lg:text-lg"}>
        <button id={"stock-row-" + item.id} type="button"
          aria-label={["View details for " + item.name, available, days].join(", ")}
          className="block min-h-12 w-full rounded-sm text-left leading-snug wrap-anywhere focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
          {item.brand?.trim() || "No brand"}
          {variantDetail && <small className="block text-sm text-muted-foreground">{variantDetail}</small>}
        </button>
      </td>
      <td className={cell + " border-r border-border/60 text-right text-lg font-semibold tabular-nums wrap-anywhere"}>{available}</td>
      <td className={cell + " " + coverageText}>
        <span>{days}</span>
        {outlook?.attention && available !== "Out of stock" && <small className="block text-sm font-semibold text-amber-900 dark:text-amber-200">
          {shortage || "Check stock or arrivals"}
        </small>}
        {supply && <small className="block text-sm">{supply}</small>}
      </td>
    </tr>;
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
  function jumpTo(productId: string) {
    const target = document.getElementById("stock-row-" + productId)?.closest("tr");
    target?.scrollIntoView({ block: "start" });
    target?.querySelector("button")?.focus({ preventScroll: true });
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
        {[...riceJumps].sort(([, a], [, b]) => b.order - a.order).map(([label, { productId }]) =>
          <button type="button" key={label} className={stationSecondary} onClick={() => jumpTo(productId)}>{label}</button>)}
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
        <section aria-label="Product balances" className={panel + " min-h-0 min-w-0 overflow-hidden"}>
          <div ref={list} className="h-full max-h-[66dvh] overflow-auto scroll-pt-16 [--stock-header-height:3.5rem] lg:max-h-none"
            tabIndex={0} aria-label="Scroll stock table" role="region">
            <table className="w-full min-w-[50rem] table-fixed border-separate border-spacing-0 text-left">
              <caption className="sr-only">Available stock and estimated days left by product variant</caption>
              <colgroup>
                <col className="w-[20%]" /><col className="w-[24%]" /><col className="w-[18%]" />
                <col className="w-[20%]" /><col className="w-[18%]" />
              </colgroup>
              <thead className="sticky top-0 z-10 bg-[var(--hq-soft)] text-base font-semibold lg:text-lg">
                <tr className="h-[var(--stock-header-height)]">
                  {["Product", "Form / Size", "Brand", "Available", "Days Left"].map((label, index) =>
                    <th key={label} scope="col" className={stockCell + " border-b border-border " + (index >= 3 ? "text-right" : "")}>{label}</th>)}
                </tr>
              </thead>
              {sections.map(({ key, title, members, summary }, groupIndex) => {
                const allMembers = productsByGroup.get(key) ?? members;
                const qualifier = duplicateTitles.has(title)
                  ? [allMembers[0].department, allMembers[0].category].filter(Boolean).join(" / ") : "";
                const fullGroup = allMembers.length > 1 && members.length === allMembers.length;
                const groupStock = fullGroup && summary?.totalState === "known" && summary.available != null
                  ? groupStockLabel(allMembers, summary.available, summary.unit) : "";
                const unknownCount = fullGroup && !groupStock
                  ? allMembers.filter(stockUnknown).length : 0;
                const missingStock = unknownCount === 1 ? "1 variant needs checking" : unknownCount + " variants need checking";
                const forms = new Map<string, { label: string; variants: PickerProduct[] }>();
                for (const item of members) {
                  const label = formSizeLabel(item);
                  const formKey = label.toLowerCase();
                  const form = forms.get(formKey) ?? { label, variants: [] };
                  form.variants.push(item);
                  forms.set(formKey, form);
                }
                const groupCell = <th scope="rowgroup" rowSpan={members.length}
                  onClick={(event) => event.stopPropagation()}
                  className={"cursor-default border-r border-b border-border/70 p-0 text-left align-top" +
                    (groupIndex > 0 ? " border-t-2 border-t-border" : "")}>
                  <div className="sticky top-[var(--stock-header-height)] px-4 py-3 wrap-anywhere lg:px-5">
                    <span className="block text-base font-bold leading-snug lg:text-lg">{title}</span>
                    {qualifier && <span className="mt-0.5 block text-sm font-medium text-muted-foreground">{qualifier}</span>}
                    {groupStock && <span className="mt-0.5 block text-sm font-medium text-muted-foreground">{groupStock} total</span>}
                    {unknownCount > 0 && <span className="mt-0.5 block text-sm font-medium text-muted-foreground">
                      {summary?.totalState === "unknown" && "Total pending · "}{missingStock}
                    </span>}
                  </div>
                </th>;
                return <tbody key={key} className={groupIndex % 2 === 0 ? "bg-card" : "bg-muted/35"}>
                  {[...forms].flatMap(([formKey, { label, variants }], formIndex) => {
                    const firstInGroup = formIndex === 0;
                    const allFormVariants = allMembers.filter((item) => formSizeLabel(item).toLowerCase() === formKey);
                    const unit = forecast?.products[variants[0].id]?.available != null ? variants[0].unit : null;
                    const amounts = variants.map((item) => forecast?.products[item.id]);
                    const packs = new Set(variants.map((item) => item.pack_size && item.pack_unit
                      ? [item.pack_size, item.pack_unit.trim().toLowerCase()].join(" ")
                      : item.pack_format?.trim().toLowerCase() ?? ""));
                    const compatible = unit && variants.length > 1 && variants.length === allFormVariants.length
                      && variants.every((item) => formatUnitLabel(item.unit, 1).trim().toLowerCase() === formatUnitLabel(unit, 1).trim().toLowerCase())
                      && packs.size === 1 && amounts.every((amount) => amount?.available != null && !amount.mixed && amount.available >= 0);
                    const total = compatible && unit ? groupStockLabel(variants, amounts.reduce((sum, item) => sum + (item?.available ?? 0), 0), unit) : "";
                    const formCell = <td rowSpan={variants.length}
                      onClick={(event) => { if (variants.length > 1) event.stopPropagation(); }}
                      className={"border-r border-b border-border/60 p-0 align-top"
                        + (variants.length > 1 ? " cursor-default" : " group-hover/variant:bg-[var(--hq-soft)] group-focus-within/variant:bg-[var(--hq-soft)]")
                        + (firstInGroup && groupIndex > 0 ? " border-t-2 border-t-border" : "")}>
                      <div className="sticky top-[var(--stock-header-height)] px-4 py-3 text-base font-semibold leading-snug wrap-anywhere lg:px-5 lg:text-lg">
                        {label}
                        {total && <small className="block text-sm font-medium text-muted-foreground">{total} total</small>}
                      </div>
                    </td>;
                    const packaging = new Set(variants.map((item) => item.pack_format?.trim().toLowerCase() ?? ""));
                    const brandKey = (item: PickerProduct) => item.brand?.trim().toLowerCase() || "";
                    const brandCounts = new Map<string, number>();
                    for (const item of variants) brandCounts.set(brandKey(item), (brandCounts.get(brandKey(item)) ?? 0) + 1);
                    return variants.map((item, index) => itemRow(item,
                      firstInGroup && index === 0 && groupIndex > 0,
                      firstInGroup && index === 0 ? groupCell : null,
                      index === 0 ? formCell : null,
                      packaging.size > 1 || (brandCounts.get(brandKey(item)) ?? 0) > 1));
                  })}
                </tbody>;
              })}
              {!sections.length && <tbody><tr><td colSpan={5} className="p-5">
                <p role="status">{attention && !query.trim() && !category && !riceOnly
                  ? "No stock needs attention right now." : "No products match your filters."}</p>
              </td></tr></tbody>}
            </table>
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
