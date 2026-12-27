"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { formSizeLabel, packSizeLabel, stockVariantLabel } from "@/app/company/[slug]/operations/catalog-guide";
import { collectPickerSections, isRiceGroup, orderedPickerSections, pinLimit, readPickerPins, riceHeadingSize, riceSize } from "@/app/company/[slug]/operations/picker-display";
import { StationDialog, stationControl, stationPrimary, stationSecondary } from "@/app/company/[slug]/operations/station-dialog";
import { StationSearchKeyboard, useStationScreen } from "@/app/company/[slug]/operations/station-input";
import { formatStockQuantity, formatUnitLabel, productUnits } from "@/app/company/[slug]/operations/station-quantity";
import { formatNetKg, progressLabel } from "@/app/company/[slug]/operations/quantity-format";
import type { PickerProduct } from "@/app/company/[slug]/operations/types";
import type { StationStockForecast, StationStockItem, StationStockQuantity } from "@/lib/db.types";
import { loadDeviceStock, loadDeviceStockItem } from "./actions";
import { CountHere } from "./count-here";
import { MovementList, RecentStockMovements } from "./recent-stock-movements";
import { summarizeFormStock, type FormStockIssue } from "./form-stock-summary";

type Snapshot = NonNullable<Awaited<ReturnType<typeof loadDeviceStock>>>;
const forecastDate = new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", timeZone: "UTC" });
const counted = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 2 });
const time = new Intl.DateTimeFormat("en-PH", { timeStyle: "short", timeZone: "Asia/Manila" });
const filtersButton = "hq-choice min-h-12 w-full rounded-lg border border-transparent px-3 py-2 text-left text-base font-medium hover:bg-muted focus-visible:outline";
const stockCell = "px-4 py-2 lg:px-5";
const stockGroupDivider = " border-t-2 border-t-[var(--station-group-divider)]";
const coverageReasons = {
  stock: "Check available stock",
  no_usage: "No stock used recently",
  stale: "Need recent activity",
  history: "Need more history",
} as const;

function daysRemaining(days: number) {
  return days < 1 ? "Less than 1 day" : "~" + counted.format(days) + (days === 1 ? " day" : " days");
}

function itemCoverage(outlook: StationStockForecast["products"][string] | undefined) {
  if (!outlook) return "—";
  if (outlook.mixed) return coverageReasons.stock;
  if (outlook.coverageReason === "out" || outlook.days === 0 || (outlook.available != null && outlook.available <= 0)) return "0 days";
  if (outlook.days != null) return daysRemaining(outlook.days);
  return outlook.coverageReason ? coverageReasons[outlook.coverageReason] : coverageReasons.history;
}
const stockViews = [["all", "All Stock"], ["in-stock", "In Stock"], ["attention", "Needs Attention"]] as const;
const panel = "rounded-xl border border-border bg-card";
const detailButton = "inline-flex min-h-11 items-center rounded-sm text-left text-sm font-medium text-muted-foreground underline underline-offset-4 focus-visible:outline";
const stockCheckButton = stationSecondary + " hq-choice w-fit min-h-11 px-3 text-sm font-semibold";
const issueAction = stationSecondary + " inline-flex items-center";

const issueText = {
  stock: { title: "Check available stock", detail: "Some stock balances need to be checked before we can estimate how long this form will last." },
  units: { title: "See separate balances", detail: "These variants use different units or packs. Open a brand for its balance and Days Left." },
  separate: { title: "See brand estimates", detail: "This group is set to track each variant separately. Open recent movements to review usage at this branch." },
  stale: { title: "Need recent activity", detail: "There is older usage history, but too little recent activity for a current estimate." },
  history: { title: "Need more history", detail: "There is too little recorded stock usage at this branch for a reliable estimate." },
  no_usage: { title: "No recent usage", detail: "The usage history shows no recent stock use for this form." },
  coverage: { title: "Days Left", detail: "This estimate uses the stock on hand and the recorded usage rate for this form." },
} satisfies Record<FormStockIssue | "coverage", { title: string; detail: string }>;

type StockIssue = {
  title: string;
  reason: FormStockIssue | "coverage";
  variants: PickerProduct[];
  unknown: PickerProduct[];
  usage?: string;
};

function formUnitLabel(variants: PickerProduct[]) {
  const labels = [...new Set(variants.map((item) => formatUnitLabel(item.unit, 1).trim().toLowerCase()).filter(Boolean))];
  return labels.map((label) => label === "kg" ? label : label[0].toUpperCase() + label.slice(1)).join(" / ");
}

function stockCheckLabel(items: PickerProduct[]) {
  const brands = new Set(items.map((item) => item.brand?.trim().toLowerCase()).filter(Boolean));
  return brands.size === items.length
    ? "Check " + brands.size + (brands.size === 1 ? " brand" : " brands")
    : "Check " + items.length + (items.length === 1 ? " item" : " items");
}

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

function underlyingStock(products: PickerProduct[], quantity: number, unit: string) {
  if (!products.length) return null;
  if (products.length === 1 && products[0].boxWeight) return progressLabel(products[0].boxWeight);
  if (products.every(({ boxWeight }) => boxWeight?.available_g != null)) {
    return formatNetKg(products.reduce((sum, p) => sum + p.boxWeight!.available_g!, 0)) + " net";
  }
  if (products.some(({ boxWeight }) => boxWeight?.pending_boxes)) return "Weight incomplete";
  const base = counted.format(quantity) + " " + formatUnitLabel(unit, quantity);
  return groupStockLabel(products, quantity, unit) === base ? null : base;
}

function StockDetails({ product, available, branch, slug, outlook, today, close }: {
  product: PickerProduct; available: string; branch: string; slug: string; close: () => void;
  outlook?: StationStockForecast["products"][string]; today?: string;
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
        {product.boxWeight && <p>{progressLabel(product.boxWeight)}</p>}
      </div>
      <div className={panel + " space-y-1 p-4"}>
        <h3 className="font-semibold">Days Left</h3>
        <p>{itemCoverage(outlook)}</p>
        {outlook?.dailyUse != null && <p className="text-sm">Average used per day · {counted.format(outlook.dailyUse)} {formatUnitLabel(product.unit, outlook.dailyUse)}</p>}
        {outlook?.shortOn && available !== "Out of stock" && <p className="text-sm">
          May run out {outlook.shortOn === today ? "today" : forecastDate.format(new Date(outlook.shortOn))}
        </p>}
        {outlook?.next && <p className="text-sm">{outlook.next.kind === "delivery" ? "Delivery" : "Batch ready"} {forecastDate.format(new Date(outlook.next.day))}</p>}
      </div>
      {error ? <p role="alert">{error}</p> : detail === undefined ? <p role="status">Loading item details…</p> : !detail
        ? <p role="status">This item is unavailable. Refresh stock and try again.</p> : <>
        <dl className="grid gap-2 sm:grid-cols-2">
          <div className={panel + " p-4"}><dt>For Checking</dt><dd className="font-semibold">{stockLabel(product, detail.checking)}</dd></div>
          <div className={panel + " p-4"}><dt>In Processing</dt><dd className="font-semibold">{stockLabel(product, detail.processing)}</dd></div>
        </dl>
        <div className={panel + " space-y-1 p-4"}>
          <h3 className="font-semibold">Recent movements</h3>
          <MovementList product={product} branch={branch} movements={detail.recent ?? (detail.latest ? [detail.latest] : [])} />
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
  const [issue, setIssue] = useState<StockIssue>();
  const [issueActionItem, setIssueActionItem] = useState<{ kind: "count" | "movements"; product: PickerProduct }>();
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

  function formSummary(label: string, title: string, variants: PickerProduct[], interchangeable: boolean) {
    const stock = summarizeFormStock(variants.map((item) => ({
      unit: item.unit,
      pack: item.pack_size && item.pack_unit
        ? JSON.stringify([item.pack_size, item.pack_unit.trim().toLowerCase()])
        : item.pack_format?.trim().toLowerCase() ?? "",
      outlook: forecast?.products[item.id],
      balances: balances.get(item.id) ?? [],
    })), interchangeable);
    const reason = stock.reason;
    const unknown = stock.unknown.map((index) => variants[index]);
    const confirmed = stock.confirmed.map((index) => variants[index]);
    const available = stock.quantity != null && confirmed.length
      ? groupStockLabel(confirmed, stock.quantity, confirmed[0].unit) + (unknown.length ? " confirmed" : "")
      : reason === "units" || confirmed.length ? "See brand rows" : "Stock unknown";
    const unit = formUnitLabel(variants);
    const caption = [label, unit].filter(Boolean).join(" · ");
    const days = stock.days;
    const dailyUse = days != null && days > 0 && stock.quantity != null ? stock.quantity / days : null;
    const usage = dailyUse != null ? counted.format(dailyUse) + " " + formatUnitLabel(variants[0].unit, dailyUse) : undefined;
    const openIssue = (reason: StockIssue["reason"]) => setIssue({ title: title + " · " + caption, reason, variants, unknown, usage });

    return <>
      <span className="block font-bold">{caption}</span>
      <span className="mt-1 block text-base font-semibold tabular-nums lg:text-lg">{available}</span>
      {stock.quantity != null && confirmed.length > 0 && !unknown.length && <span className="block text-sm font-medium tabular-nums">
        {underlyingStock(confirmed, stock.quantity, confirmed[0].unit)}
      </span>}
      {unknown.length > 0 && <button type="button" className={stockCheckButton + " mt-2"} onClick={() => openIssue("stock")}>
        {stockCheckLabel(unknown)}
      </button>}
      {days === 0 ? <span className="mt-1 block text-sm font-medium text-muted-foreground">0 days left</span>
        : days != null ? <button type="button" className={detailButton + " block"} onClick={() => openIssue("coverage")}>
          {daysRemaining(days)} left
        </button> : reason && (reason === "stock" && unknown.length > 0
          ? <span className="mt-1 block text-sm font-medium text-muted-foreground">Days Left · Pending stock check</span>
          : <button type="button" className={detailButton + " block"} onClick={() => openIssue(reason)}>
            Days Left · {issueText[reason].title}
          </button>)}
    </>;
  }

  function itemRow(item: PickerProduct, divider: string, groupCell: ReactNode, formCell: ReactNode,
    showDetail: boolean, singleVariant: boolean) {
    const available = itemStockLabel(item);
    const variantDetail = showDetail ? stockVariantLabel(item, !stockUnknown(item) && available !== "Out of stock") : "";
    const cell = stockCell + " group-hover/variant:bg-[var(--hq-soft)] group-focus-within/variant:bg-[var(--hq-soft)]" + divider;

    return <tr key={item.id} className="group/variant h-16 cursor-pointer" onClick={() => setSelected(item)}>
      {groupCell}
      {formCell}
      <td colSpan={singleVariant ? 2 : 1} className={cell + " text-base wrap-anywhere lg:text-lg" + (singleVariant ? "" : " border-r border-border/60")}>
        <button id={"stock-row-" + item.id} type="button"
          aria-label={["View details for " + item.name, available, itemCoverage(forecast?.products[item.id])].join(", ")}
          className="block min-h-12 w-full rounded-sm text-left leading-snug wrap-anywhere underline decoration-border underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
          {item.brand?.trim() || "No brand"}
          {variantDetail && <small className="block text-sm text-muted-foreground">{variantDetail}</small>}
        </button>
      </td>
      {!singleVariant && <td className={cell + " text-right text-lg font-semibold tabular-nums wrap-anywhere"}>{available}
        {item.boxWeight && <small className="block font-medium">{progressLabel(item.boxWeight)}</small>}</td>}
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
    <header className="grid grid-cols-[auto_1fr_auto] items-center gap-3 border-b border-border pb-2.5">
      <button type="button" className={stationSecondary} onClick={onHome}>← Home</button>
      <h1 className="text-center text-2xl font-semibold tracking-tight">{data ? `Stock at ${data.branch}` : "View Stock"}</h1>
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
            <table className="w-full min-w-[44rem] table-fixed border-separate border-spacing-0 text-left">
              <caption className="sr-only">Available stock and estimated days left by form and brand</caption>
              <colgroup>
                <col className="w-[15%]" /><col className="w-[37%]" />
                <col className="w-[26%]" /><col className="w-[22%]" />
              </colgroup>
              <thead className="sticky top-0 z-10 bg-card text-base font-semibold lg:text-lg">
                <tr className="h-[var(--stock-header-height)]">
                  {["Product", "Form / Size", "Brand", "Available by brand"].map((label, index) =>
                    <th key={label} scope="col" className={stockCell + " border-b border-border " + (index >= 3 ? "text-right" : "")}>{label}</th>)}
                </tr>
              </thead>
              {sections.map(({ key, title, members, summary }, groupIndex) => {
                const allMembers = productsByGroup.get(key) ?? members;
                const qualifier = duplicateTitles.has(title)
                  ? [allMembers[0].department, allMembers[0].category].filter(Boolean).join(" / ") : "";
                const forms = new Map<string, { label: string; variants: PickerProduct[] }>();
                for (const item of members) {
                  const label = formSizeLabel(item);
                  const formKey = label.toLowerCase();
                  const form = forms.get(formKey) ?? { label, variants: [] };
                  form.variants.push(item);
                  forms.set(formKey, form);
                }
                const groupStock = forms.size > 1 && members.length === allMembers.length
                  && summary?.totalState === "known" && summary.available != null
                  ? groupStockLabel(allMembers, summary.available, summary.unit) : "";
                const groupCell = <th scope="rowgroup" rowSpan={members.length}
                  onClick={(event) => event.stopPropagation()}
                  className={"cursor-default border-r border-b border-border/70 p-0 text-left align-top" +
                    (groupIndex > 0 ? stockGroupDivider : "")}>
                  <div className="sticky top-[var(--stock-header-height)] px-4 py-3 wrap-anywhere lg:px-5">
                    <span className="block text-base font-bold leading-snug lg:text-lg">{title}</span>
                    {qualifier && <span className="mt-0.5 block text-sm font-medium text-muted-foreground">{qualifier}</span>}
                    {groupStock && <span className="mt-0.5 block text-sm font-medium text-muted-foreground">{groupStock} total</span>}
                    {groupStock && summary?.available != null && <span className="block text-sm font-medium tabular-nums">
                      {underlyingStock(allMembers, summary.available, summary.unit)}
                    </span>}
                  </div>
                </th>;
                return <tbody key={key} className={groupIndex % 2 === 0 ? "bg-card" : "bg-[var(--station-group-surface)]"}>
                  {[...forms].flatMap(([formKey, { label, variants }], formIndex) => {
                    const firstInGroup = formIndex === 0;
                    const allFormVariants = allMembers.filter((item) => formSizeLabel(item).toLowerCase() === formKey);
                    const hasGroupDivider = firstInGroup && groupIndex > 0;
                    const formDivider = hasGroupDivider ? stockGroupDivider : firstInGroup ? "" : " border-t border-t-border";
                    const formCell = <td rowSpan={variants.length}
                      onClick={(event) => event.stopPropagation()}
                      className={"cursor-default border-r border-border/60 p-0 align-top" + formDivider}>
                      <div className="sticky top-[var(--stock-header-height)] px-4 py-3 text-base leading-snug wrap-anywhere lg:px-5 lg:text-lg">
                        {formSummary(label, title, allFormVariants, !!summary?.substitutes)}
                      </div>
                    </td>;
                    const packaging = new Set(variants.map((item) => item.pack_format?.trim().toLowerCase() ?? ""));
                    const brandKey = (item: PickerProduct) => item.brand?.trim().toLowerCase() || "";
                    const brandCounts = new Map<string, number>();
                    for (const item of variants) brandCounts.set(brandKey(item), (brandCounts.get(brandKey(item)) ?? 0) + 1);
                    return variants.map((item, index) => itemRow(item,
                      index === 0 ? formDivider : " border-t border-t-border/60",
                      firstInGroup && index === 0 ? groupCell : null,
                      index === 0 ? formCell : null,
                      packaging.size > 1 || (brandCounts.get(brandKey(item)) ?? 0) > 1,
                      allFormVariants.length === 1));
                  })}
                </tbody>;
              })}
              {!sections.length && <tbody><tr><td colSpan={4} className="p-5">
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
    {issue && data && !issueActionItem && <StationDialog title={issueText[issue.reason].title} subtitle={issue.title + " · " + data.branch}
      onDismiss={() => setIssue(undefined)}>
      <div className="space-y-4">
        <p>{issueText[issue.reason].detail}</p>
        {issue.usage && <p className="font-semibold">Average used per day · {issue.usage}</p>}
        <ul className="divide-y divide-border rounded-xl border border-border">
          {(issue.reason === "stock" && issue.unknown.length ? issue.unknown : issue.variants).map((item) => {
            const kind = issue.reason === "stock" && issue.unknown.length ? "count" : "movements";
            return <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <span>
                <strong className="block">{item.brand?.trim() || item.name}</strong>
                {item.brand?.trim() && <small className="block text-sm text-muted-foreground">{item.name}</small>}
              </span>
              <button type="button" className={issueAction} onClick={() => setIssueActionItem({ kind, product: item })}>
                {kind === "count" ? "Count here" : "Recent movements"}
              </button>
            </li>;
          })}
        </ul>
      </div>
    </StationDialog>}
    {issueActionItem && data && (issueActionItem.kind === "count"
      ? <CountHere key={issueActionItem.product.id} product={issueActionItem.product} branch={data.branch} slug={slug}
        close={() => setIssueActionItem(undefined)} />
      : <RecentStockMovements key={issueActionItem.product.id} product={issueActionItem.product} branch={data.branch} slug={slug}
        close={() => setIssueActionItem(undefined)} />)}
    {selected && data && <StockDetails key={selected.id} product={selected} slug={slug} branch={data.branch}
      available={itemStockLabel(selected)} outlook={forecast?.products[selected.id]} today={forecast?.today}
      close={() => setSelected(undefined)} />}
  </main>;
}
