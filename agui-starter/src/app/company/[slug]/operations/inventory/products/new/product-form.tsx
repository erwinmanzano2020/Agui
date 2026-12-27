"use client";

import { pickerTileColors, pickerTileLabelLimit } from "../../../picker-appearance";
import { pickerLayoutAppearance, pickerLayoutCardName, productPickerCard } from "../../../picker-layout";
import { formatUnitLabel } from "../../../quantity-format";
import type { PickerLayout, PickerTileAppearance } from "@/lib/operations-picker-layout.types";
import type { CatalogChoice, OperationsBoxWeight, PlanningGroup } from "@/lib/db.types";
import type { ProductSupplyMethod, ProductTemplateChoice } from "@/lib/operations-processing.types";
import Link from "next/link";
import { flushSync } from "react-dom";
import { useActionState, useEffect, useId, useRef, useState } from "react";
import { cardModes, formSizeLabel, resolveCountingUnits, suggestedVariantName, type CountingUnitDraft, type UnitCodes } from "../../../catalog-guide";
import { stationControl, stationPrimary, stationSecondary } from "../../../station-dialog";
import type { CardMode, CatalogGroup, PickerSettings } from "../../../types";
import { choicesFor, optionValues } from "../catalog-options";
import { catalogPickerProduct, type CatalogPreviewProduct } from "../catalog-preview-product";
import { InlineCatalogOption } from "./inline-catalog-option";
import { AppearancePreview, BelongsPreview, IdentityPreview } from "./product-setup-preview";
import { saveProduct, updateProductGroup } from "./actions";

const card = "space-y-3 rounded-xl border border-border p-4";
const withPreview = "grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,0.62fr)]";
const field = "block min-w-0 space-y-1 text-sm font-medium";
const sections = { general: "General", units: "Units & Packaging", picker: "ICC Picker", planning: "Planning" };
type Section = keyof typeof sections;

const optionModes = cardModes.map(({ value, label }) => <option key={value} value={value}>{label}</option>);

function CountingUnitCodes({ unit, codes, onChange, base = false }: {
  unit: string; codes: Partial<UnitCodes>; onChange: (changes: Partial<UnitCodes>) => void; base?: boolean;
}) {
  return <div className="grid gap-2 sm:grid-cols-2">
    <label className={field}>{unit} SKU (optional)
      <input name={base ? "base_unit_sku" : undefined} className={stationControl} maxLength={50}
        value={codes.sku ?? ""} onChange={(event) => onChange({ sku: event.target.value })} />
    </label>
    <label className={field}>{unit} barcode (optional)
      <input name={base ? "base_unit_barcode" : undefined} className={stationControl} maxLength={64}
        value={codes.barcode ?? ""} spellCheck={false} autoComplete="off"
        onChange={(event) => onChange({ barcode: event.target.value })} />
    </label>
  </div>;
}

export function ProductForm({ slug, productId, inventory, groups, initialGroup, product, duplicate, options, catalog, layout, focusVariant = false, templates, supplyMethod, stockSummaries, boxWeight, leadDays }: {
  leadDays?: number; templates: ProductTemplateChoice[]; supplyMethod: ProductSupplyMethod | null; stockSummaries: PlanningGroup[];
  slug: string; productId: string; inventory: string; groups: CatalogGroup[]; initialGroup?: CatalogGroup;
  product?: PickerSettings; boxWeight?: OperationsBoxWeight; duplicate?: PickerSettings; options: CatalogChoice[];
  catalog: CatalogPreviewProduct[]; layout: PickerLayout; focusVariant?: boolean;
}) {
  const source = product ?? duplicate;
  const optionsId = useId();
  const [section, setSection] = useState<Section>("general");
  const variantInput = useRef<HTMLInputElement>(null);
  const [addedOptions, setAddedOptions] = useState<CatalogChoice[]>([]);
  useEffect(() => { if (focusVariant) variantInput.current?.focus(); }, [focusVariant]);
  const availableOptions = [...addedOptions, ...options];
  function inline(kind: CatalogChoice["kind"], title: string, select: (label: string) => void, parent = "") {
    return <InlineCatalogOption slug={slug} kind={kind} title={title} parent={parent}
      onSave={(option) => { setAddedOptions((current) => [...current, option]); select(option.label); }} />;
  }
  const [state, action, pending] = useActionState(saveProduct.bind(null, slug, productId, product?.edit_version ?? null), {});
  const [groupId, setGroupId] = useState(initialGroup?.id ?? "");
  const [newGroup, setNewGroup] = useState({
    department: "", category: source?.category ?? "", group: source?.section ?? "",
  });
  const summaryConfig = stockSummaries.find((item) => item.id === groupId);
  const [variant, setVariant] = useState({
    brand: source?.brand ?? "", product_line: source?.product_line ?? "", form: product?.form ?? "", pack_format: source?.pack_format ?? "",
    pack_size: source?.pack_size ?? "", pack_unit: source?.pack_size ? source?.pack_unit ?? "" : "",
  });
  const [mode, setMode] = useState<CardMode>(initialGroup?.card_by ?? "item");
  const [savedModes, setSavedModes] = useState<Record<string, CardMode>>({});
  const [groupSave, setGroupSave] = useState({ pending: false, message: "", error: false });
  const [name, setName] = useState(product?.auto_display_name && product.name_editable !== false ? "" : product?.name ?? "");
  const [sku, setSku] = useState(product?.sku ?? "");
  const [tileLabel, setTileLabel] = useState(product?.tile_label ?? "");
  const [tileColor, setTileColor] = useState(source?.tile_color ?? "");
  const [stockUnit, setStockUnit] = useState(source?.base_unit ?? "Piece");
  const [boxMode, setBoxMode] = useState(boxWeight?.mode ?? "");
  const [fixedKg, setFixedKg] = useState(() => boxWeight?.fixed_g ? String(boxWeight.fixed_g / 1000) : "");
  const [separateLabel, setSeparateLabel] = useState(() => Boolean(boxWeight?.fixed_g && source?.pack_size
    && (!/^(kg|kilograms?)$/i.test(source.pack_unit ?? "") || Number(source.pack_size) * 1000 !== boxWeight.fixed_g)));
  const [confirmGroupMove, setConfirmGroupMove] = useState(false);
  const [editedCard, setEditedCard] = useState<{ token: string; appearance: PickerTileAppearance }>();
  const [whole, setWhole] = useState(source?.base_whole ?? true);
  function codesFor(label: string) {
    const codes = product?.unit_codes?.find((entry) => entry.unit === label.trim().toLowerCase());
    return { sku: codes?.sku ?? "", barcode: codes?.barcode ?? "" };
  }
  const [baseCodes, setBaseCodes] = useState(() => codesFor(stockUnit));
  const [rows, setRows] = useState<CountingUnitDraft[]>(() => source?.units.map((unit, index) => ({
    id: String(index + 1), label: unit.label, amount: unit.factor, of: "stock", whole: unit.whole, ...codesFor(unit.label),
  })) ?? []);
  const nextUnit = useRef(source?.units.length ?? 0);
  const group = groups.find((item) => item.id === groupId);
  const groupName = group?.name ?? newGroup.group.trim();
  const category = group?.category ?? newGroup.category.trim();
  const department = group?.department ?? newGroup.department.trim();
  const configuredMode = group ? savedModes[groupId] ?? group.card_by : mode;
  const changedMode = Boolean(group && configuredMode !== mode);
  const isBox = /^box(?:es)?$/i.test(stockUnit.trim());
  const fixed = isBox && boxMode === "fixed";
  const useNetAsPack = fixed && !separateLabel;
  const pack = useNetAsPack ? { ...variant, pack_size: fixedKg, pack_unit: "kg" } : variant;
  const movesGroup = Boolean(product?.group_id && product.group_id !== groupId);
  const tracksBoxWeight = isBox && Boolean(boxMode);
  const countWhole = tracksBoxWeight || whole;
  const changesWeight = Boolean(product && isBox && (boxMode !== (boxWeight?.mode ?? "")
    || fixed && Math.round(Number(fixedKg) * 1000) !== boxWeight?.fixed_g));
  const autoName = suggestedVariantName(groupName, pack);
  const productName = name.trim() || autoName;
  const savedRows = rows.map((row) => ({ ...row, whole: countWhole || row.whole }));
  const { units, error: unitError } = resolveCountingUnits(stockUnit, countWhole, savedRows);
  const loose = variant.pack_format.trim().toLowerCase() === "loose";
  const departments = choicesFor(availableOptions, "department", "", newGroup.department);
  const categories = choicesFor(availableOptions, "category", department, newGroup.category);
  const unitChoices = choicesFor(availableOptions, "unit");
  const brandChoices = choicesFor(availableOptions, "brand", "", variant.brand);
  const formChoices = choicesFor(availableOptions, "form", "", variant.form);
  const lineChoices = optionValues([
    ...choicesFor(availableOptions, "product_line"),
    ...catalog.filter((item) => item.group_id === groupId && !options.some((option) => option.kind === "product_line"
      && option.archived && option.label.toLowerCase() === item.product_line?.toLowerCase())
      && (item.brand ?? "").trim().toLowerCase() === variant.brand.trim().toLowerCase()).map((item) => item.product_line),
  ]);
  const previewGroup = { name: groupName || "Product group", category: category || "Category", department, card_by: mode };
  const previewDraft = catalogPickerProduct({ ...pack, id: productId, group_id: groupId || "preview", name: productName || "New product",
    sku, base_unit: stockUnit, caption: null, tile_label: tileLabel, tile_color: tileColor }, previewGroup);
  const preview = { draft: previewDraft, layout, groupColor: group?.tile_color ?? undefined,
    products: [...catalog.filter((item) => groupId && item.group_id === groupId && item.id !== productId)
      .map((item) => catalogPickerProduct(item, previewGroup)), previewDraft] };
  const cardInfo = productPickerCard(previewDraft, preview.products, layout, preview.groupColor);
  const usesCardSetting = cardInfo.options.length > 1 || Boolean(cardInfo.override);
  const cardToken = JSON.stringify([previewDraft.group_id, cardInfo.key]);
  const pendingAppearance = usesCardSetting && editedCard?.token === cardToken ? editedCard.appearance : undefined;
  const automaticLabel = pickerLayoutAppearance(previewDraft.section, cardInfo.options, { label: "", color: "" }).label;
  const editedAppearance = pendingAppearance ?? {
    label: cardInfo.override?.label ?? (cardInfo.appearance.label === automaticLabel ? "" : cardInfo.appearance.label),
    color: cardInfo.appearance.color,
  };
  function editAppearance(change: Partial<PickerTileAppearance>) {
    if (usesCardSetting) setEditedCard({ token: cardToken, appearance: { ...editedAppearance, ...change } });
    else {
      if (change.label !== undefined) setTileLabel(change.label);
      if (change.color !== undefined) setTileColor(change.color);
    }
  }


  function selectGroup(id: string) {
    setGroupId(id);
    setConfirmGroupMove(false);
    setMode(savedModes[id] ?? groups.find((item) => item.id === id)?.card_by ?? "item");
    setGroupSave({ pending: false, message: "", error: false });
  }

  async function saveGroupMode() {
    if (!group || !changedMode || groupSave.pending) return;
    setGroupSave({ pending: true, message: "", error: false });
    try {
      const result = await updateProductGroup(slug, group.id, mode);
      if (result.error) setGroupSave({ pending: false, message: result.error, error: true });
      else {
        setSavedModes((current) => ({ ...current, [group.id]: mode }));
        setGroupSave({ pending: false, message: "Card setting saved for this group.", error: false });
      }
    } catch {
      setGroupSave({ pending: false, message: "Could not confirm the group save. Try again.", error: true });
    }
  }

  function editUnit(id: string, changes: Partial<CountingUnitDraft>) {
    setRows((current) => current.map((row) => row.id === id ? { ...row, ...changes } : row));
  }

  function editVariant(key: keyof typeof variant, value: string) {
    setVariant((current) => key === "pack_format" && value.trim().toLowerCase() === "loose"
      ? { ...current, pack_format: value, pack_size: "", pack_unit: "" }
      : key === "pack_size" && !value.trim()
        ? { ...current, pack_size: "", pack_unit: "" }
      : { ...current, [key]: value });
  }

  return <form action={action} className="space-y-4" onInvalidCapture={(event) => {
    const invalid = (event.target as HTMLElement).closest<HTMLElement>("[data-section]")?.dataset.section as Section | undefined;
    if (invalid && invalid !== section) flushSync(() => setSection(invalid));
  }}>
      {state.error && <p role="alert" className="rounded-lg border border-border p-3 text-red-700 dark:text-red-300">{state.error}</p>}
      <div className="flex flex-wrap items-center gap-3 text-sm">
        {duplicate && <p>Setup copied from <strong>{duplicate.name}</strong>. Choose the new variant and enter its own codes.</p>}
        <Link href={inventory + "/products/options"} target="_blank" rel="noopener" className="underline">Catalog Settings</Link>
      </div>
      <div role="group" aria-label="Product sections" className="sticky top-0 z-10 flex flex-wrap gap-2 border-b border-border bg-background py-2">
        {(Object.keys(sections) as Section[]).map((key) => <button type="button" key={key}
          aria-pressed={section === key} onClick={() => setSection(key)}
          className={stationSecondary + " aria-pressed:border-primary aria-pressed:bg-[var(--hq-soft)]"}>
          {sections[key]}
        </button>)}
      </div>
      <section hidden={section !== "general"} data-section="general" className="space-y-4">
      <div className={withPreview}>
      <fieldset disabled={pending || groupSave.pending} className={card}>
        <legend className="px-1 font-semibold">1. Where it belongs</legend>
        <label className={field}>Product group
          <select name="group_id" className={stationControl} value={groupId} onChange={(event) => selectGroup(event.target.value)}>
            <option value="">+ Add product group</option>
            {groups.filter((item) => !item.archived || item.id === product?.group_id).map((item) => <option key={item.id} value={item.id}>
              {[item.department, item.category, item.name].filter(Boolean).join(" / ")}
            </option>)}
          </select>
        </label>
        {group ? <input type="hidden" name="group_name" value={group.name} /> : <>
          <label className={field}>Department (optional)
            <select name="department" className={stationControl} value={newGroup.department}
              onChange={(event) => setNewGroup({ ...newGroup, department: event.target.value, category: "" })}>
              <option value="">No department</option>
              {departments.map((value) => <option key={value}>{value}</option>)}
            </select>
          </label>
          {inline("department", "department", (department) => setNewGroup({ ...newGroup, department, category: "" }))}
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label className={field}>Category
              <select name="category" className={stationControl} value={newGroup.category} required
                onChange={(event) => setNewGroup({ ...newGroup, category: event.target.value })}>
                <option value="">Select a category</option>
                {categories.map((value) => <option key={value}>{value}</option>)}
              </select>
            </label>
            {inline("category", "category", (category) => setNewGroup({ ...newGroup, category }), department)}</div>
            <label className={field}>New group name
              <input name="group" className={stationControl} value={newGroup.group} maxLength={80}
                placeholder="e.g. Rice or Hotdogs" required onChange={(event) => setNewGroup({ ...newGroup, group: event.target.value })} />
            </label>
          </div>
        </>}
        <label className={field}>Group the stock picker by
          <select name="card_by" className={stationControl} value={mode} onChange={(event) => {
            setMode(event.target.value as CardMode);
            setGroupSave({ pending: false, message: "", error: false });
          }}>{optionModes}</select>
        </label>
        <p className="text-sm">Form / Size uses the same labels as ICC View Stock. This setting applies to the whole product group.</p>
        {changedMode && <button type="button" className={stationSecondary} onClick={saveGroupMode}>Save group setting</button>}
        {groupSave.message && <p role={groupSave.error ? "alert" : "status"} className="text-sm">{groupSave.message}</p>}
        {group && <Link className="inline-flex min-h-10 items-center underline" target="_blank" rel="noopener"
          href={inventory + "/products/groups?group=" + group.id}>Edit group settings</Link>}
      </fieldset>
      <BelongsPreview {...preview} />
      </div>

      <div className={withPreview}>
      <fieldset disabled={pending} className={card}>
        <legend className="px-1 font-semibold">2. Identify this variant</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label className={field}>Brand
            <select name="brand" className={stationControl} value={variant.brand} onChange={(event) => editVariant("brand", event.target.value)}>
              <option value="">Unbranded</option>
              {brandChoices.map((value) => <option key={value}>{value}</option>)}
            </select>
          </label>
          {inline("brand", "brand", (brand) => editVariant("brand", brand))}</div>
          <div><label className={field}>Product Line (optional)
            <input name="product_line" className={stationControl} list={optionsId + "-lines"} maxLength={80}
              value={variant.product_line} placeholder="e.g. Siomai" onChange={(event) => editVariant("product_line", event.target.value)} />
          </label>
          {inline("product_line", "product line", (line) => editVariant("product_line", line))}</div>
          <div><label className={field}>Variant (optional)
            <input ref={variantInput} name="form" className={stationControl} list={optionsId + "-variants"} maxLength={80}
              value={variant.form} placeholder="e.g. Pork, Sliced #3, or Medium" onChange={(event) => editVariant("form", event.target.value)} />
          </label>
          {inline("form", "variant", (form) => editVariant("form", form))}</div>
          <datalist id={optionsId + "-lines"}>{lineChoices.map((value) => <option key={value} value={value} />)}</datalist>
          <datalist id={optionsId + "-variants"}>{formChoices.map((value) => <option key={value} value={value} />)}</datalist>
        </div>
        {movesGroup && <label className="flex items-start gap-2 rounded-lg border border-border p-3 text-sm">
          <input type="checkbox" name="confirm_group_move" required checked={confirmGroupMove} onChange={(event) => setConfirmGroupMove(event.target.checked)} />
          Move this item to {groupName || "the new group"} in the ICC picker, Stock &amp; Planning, and Movement summaries.
        </label>}
        <label className={field}>Display name (optional)
          <input name="name" value={name} className={stationControl} maxLength={120} readOnly={product?.name_editable === false}
            placeholder={autoName || "Generated from the details above"}
            onChange={(event) => setName(event.target.value)} />
        </label>
        {product?.name_editable === false && <p className="text-sm">This name comes from the shared catalog. You can edit this workspace’s group, SKU, and counting units.</p>}
        <label className={field}>Product SKU (optional)
          <input name="sku" className={stationControl} maxLength={50} value={sku} placeholder="e.g. RICE-JAS-25"
            onChange={(event) => setSku(event.target.value)} />
        </label>
      </fieldset>
      <IdentityPreview {...preview} />
      </div>
      </section>
      <section hidden={section !== "picker"} data-section="picker">

      <div className={withPreview}>
      <fieldset disabled={pending} className={card}>
        <legend className="px-1 font-semibold">Picker appearance</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={field}>Big label (optional)
            <input value={usesCardSetting ? editedAppearance.label : tileLabel} maxLength={pickerTileLabelLimit} placeholder="e.g. BP or #3"
              className={stationControl} onChange={(event) => editAppearance({ label: event.target.value })} />
          </label>
          <label className={field}>Tile color
            <select value={usesCardSetting ? editedAppearance.color : tileColor} className={stationControl} onChange={(event) => editAppearance({ color: event.target.value })}>
              {pickerTileColors.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        </div>
        <input type="hidden" name="tile_label" value={tileLabel} />
        <input type="hidden" name="tile_color" value={tileColor} />
        {pendingAppearance && <input type="hidden" name="picker_card_appearance" value={JSON.stringify({
          ...pendingAppearance, key: cardInfo.key, revision: cardInfo.revision,
        })} />}
        <p className="text-sm">{cardInfo.options.length > 1
          ? `Edits the shared ${pickerLayoutCardName(cardInfo.options)} tile for all ${cardInfo.options.length} choices in Receive and Send.`
          : "Applies to this tile in Receive and Send."}</p>
      </fieldset>
      <AppearancePreview {...preview} pendingAppearance={pendingAppearance} />
      </div>
      </section>
      <section hidden={section !== "units"} data-section="units">
      <div className={withPreview}>
      <fieldset disabled={pending} className={card}>
        <legend className="px-1 font-semibold">Units &amp; Packaging</legend>
        <label className={field}>Stock unit
          {product ? <input name="unit" value={stockUnit} className={stationControl} readOnly /> :
            <select name="unit" className={stationControl} value={stockUnit} required onChange={(event) => {
              setStockUnit(event.target.value);
              if (!/^box(?:es)?$/i.test(event.target.value.trim())) setBoxMode("");
              setBaseCodes({ sku: "", barcode: "" });
            }}>
              {optionValues(unitChoices, stockUnit, true).map((value) => <option key={value}>{value}</option>)}
            </select>}
        </label>
        {!product && inline("unit", "stock unit", (unit) => { setStockUnit(unit); setBaseCodes({ sku: "", barcode: "" }); })}
        {product && <p className="text-sm">Stock unit is fixed. You can add or change how staff count packs and cases below.</p>}
        <label className="flex min-h-10 items-center gap-2 text-sm">
          <input type="checkbox" name="stock_whole" checked={countWhole} disabled={tracksBoxWeight} onChange={(event) => setWhole(event.target.checked)} />
          {tracksBoxWeight ? "Weight-tracked stock is counted in whole boxes." : "Count in whole numbers"}
        </label>
        {isBox && <div className="space-y-2">
          {duplicate && boxWeight && <p className="text-sm">Weight setting copied. Check it for the new brand and pack before saving.</p>}
          <label className={field}>Box weight
            <select name="box_weight_mode" value={boxMode} onChange={(event) => {
              setBoxMode(event.target.value);
              if (event.target.value === "fixed" && !fixedKg && /^(kg|kilograms?)$/i.test(variant.pack_unit)) setFixedKg(String(variant.pack_size));
            }} className={stationControl}>
              <option value="">Count only</option>
              <option value="fixed">Fixed net kg per box</option>
              <option value="variable">Measure each box</option>
            </select>
          </label>
          {boxMode === "fixed" && <label className={field}>Net kg per box
            <input name="fixed_box_kg" type="number" min="0.001" step="0.001" required className={stationControl}
              max="100000" value={fixedKg} onChange={(event) => setFixedKg(event.target.value)} />
          </label>}
          {boxMode === "variable" && <p className="text-sm">Receive and Send ask for the actual net weight of each box.</p>}
        </div>}
        {fixed && <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={separateLabel} onChange={(event) => setSeparateLabel(event.target.checked)} />
          Use a separate pack label on the product
        </label>}
        {useNetAsPack && <>
          <input type="hidden" name="use_net_as_pack" value="on" />
          <input type="hidden" name="pack_size" value={fixedKg} />
          <input type="hidden" name="pack_unit" value="kg" />
          <p className="text-sm">Net kg per box is also used in the generated product name.</p>
        </>}
        {boxMode === "variable" && <p className="text-sm">Optional pack size is a label. Each transaction uses the measured weight.</p>}
        {changesWeight && <p className="text-sm text-muted-foreground">
          {fixed ? "Current boxes and future transactions use this weight. Saved receipts keep their original values."
            : boxMode === "variable" ? "Start tracking now. Current boxes stay unweighed until identified at dispatch or verified by Physical Count."
            : "Existing receipts keep their recorded weights."}
        </p>}
          <label className={field}>Pack format
            <input name="pack_format" className={stationControl} value={variant.pack_format} maxLength={30}
              placeholder="e.g. Sack, Pack, or Loose" onChange={(event) => editVariant("pack_format", event.target.value)} />
          </label>
          {!loose && !useNetAsPack && <div className="grid grid-cols-[2fr_1fr] gap-2">
            <label className={field}>Pack size
              <input name="pack_size" className={stationControl} inputMode="decimal" value={variant.pack_size} maxLength={11}
                placeholder="e.g. 25" onChange={(event) => editVariant("pack_size",event.target.value)} />
            </label>
            <div><label className={field}>Size unit
              <select name="pack_unit" className={stationControl} value={variant.pack_unit} disabled={!variant.pack_size.trim()}
                onChange={(event) => editVariant("pack_unit",event.target.value)}>
                <option value="">Select unit</option>
                {optionValues(unitChoices.filter((unit) => unit.length <= 15), variant.pack_unit, true).map((value) => <option key={value}>{value}</option>)}
              </select>
            </label>
            {inline("unit", "size unit", (unit) => editVariant("pack_unit", unit))}</div>
          </div>}
        <CountingUnitCodes unit={stockUnit || "Stock unit"} base codes={baseCodes}
          onChange={(changes) => setBaseCodes((current) => ({ ...current, ...changes }))} />
        <h2 className="font-semibold">Counting units (optional)</h2>
        <p className="text-sm">For eggs, add Tray with 30 pieces first. Then add Case with 12 trays. Agui calculates 360 pieces per case.</p>
        {rows.map((row, index) => <div key={row.id} className="space-y-2 rounded-lg border border-border p-3">
          <div className="grid gap-2 sm:grid-cols-3">
            <label className={field}>Unit {index + 1} name
              <select className={stationControl} value={row.label} onChange={(event) =>
                editUnit(row.id, { label: event.target.value, sku: "", barcode: "" })}>
                <option value="">Select a unit</option>
                {optionValues(unitChoices, row.label, true).map((value) => <option key={value}>{value}</option>)}
              </select>
            </label>
            <label className={field}>Contains
              <input className={stationControl} value={row.amount} inputMode="decimal" placeholder="e.g. 30" onChange={(event) => editUnit(row.id,{ amount: event.target.value })} />
            </label>
            <label className={field}>Counted in
              <select className={stationControl} value={row.of} onChange={(event) => editUnit(row.id,{ of: event.target.value })}>
                <option value="stock">{stockUnit || "Stock unit"}</option>
                {rows.slice(0,index).filter((item) => item.label.trim()).map((item) =>
                  <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
            </label>
          </div>
          {inline("unit", "unit option", (label) => editUnit(row.id, { label, sku: "", barcode: "" }))}
          {row.label && <CountingUnitCodes unit={row.label} codes={row} onChange={(changes) => editUnit(row.id, changes)} />}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {!whole && <label className="flex min-h-10 items-center gap-2 text-sm">
              <input type="checkbox" checked={row.whole} onChange={(event) => editUnit(row.id,{ whole: event.target.checked })} />
              Whole packages only
            </label>}
            <button type="button" className="min-h-10 text-sm underline" onClick={() => setRows((current) =>
              current.filter((item) => item.id !== row.id).map((item) => item.of === row.id ? { ...item, of: "stock", amount: "" } : item))}>
              Remove unit {index + 1}
            </button>
          </div>
        </div>)}
        {rows.length < 8 && <button type="button" className={stationSecondary} onClick={() => {
          const id = String(++nextUnit.current);
          setRows((current) => current.concat({ id, label: "", amount: "", of: "stock", whole: true }));
        }}>Add counting unit</button>}
        <input type="hidden" name="unit_rows" value={JSON.stringify(savedRows)} />
        {rows.length > 0 && unitError && <p className="text-sm">{unitError}</p>}
      </fieldset>
      <aside className={card + " lg:sticky lg:top-16"} aria-label="Counting preview">
        <h2 className="font-semibold">Quantity entry preview</h2>
        {fixed && fixedKg && <p className="text-sm">1 box = {fixedKg} kg net</p>}
        {isBox && boxMode === "variable" && <p className="text-sm">Enter the weight of each box.</p>}
        <div className="flex flex-wrap gap-2">
          {units.slice().sort((a, b) => Number(b.factor) - Number(a.factor)).map((unit) => <span key={unit.label}
            className="rounded-lg border border-border px-3 py-2 text-sm">{unit.label}</span>)}
          <span className="rounded-lg border border-border px-3 py-2 text-sm">{stockUnit}</span>
        </div>
        {units.map((unit) => <p key={unit.label} className="text-sm">1 {unit.label} = {unit.factor} {formatUnitLabel(stockUnit, Number(unit.factor))}</p>)}
        {[{ label: stockUnit, ...baseCodes }, ...rows].filter((row) => row.label && (row.sku || row.barcode)).map((row) =>
          <p key={row.label} className="break-words text-sm">{[row.label, row.sku, row.barcode].filter(Boolean).join(" · ")}</p>)}
      </aside>
      </div>
      </section>
      <section hidden={section !== "planning"} data-section="planning" className="space-y-4">
      <fieldset className="space-y-2 rounded-xl border border-border p-4">
        <legend className="px-1 font-medium">Processing templates</legend>
        <label className="grid gap-1">How do you get this variant?
          <select name="supply_method" defaultValue={supplyMethod ?? ""} className="rounded-lg border border-border bg-background p-2">
            <option value="">Choose how you stock it</option><option value="purchased">Purchased</option>
            <option value="in_house">Made in-house</option><option value="both">Purchased and made in-house</option>
          </select>
        </label>
        <p className="text-sm">Link this variant to an existing process. Changes apply to new batches.</p>
        {templates.map((template) => {
          const formName = variant.form.trim().toLowerCase();
          const rule = groupId === template.materialGroup && formName === template.materialForm ? "Material used"
            : groupId === template.outputGroup && formName === template.outputForm ? "Output made in-house" : null;
          return <label key={template.id} className="grid items-center gap-2 sm:grid-cols-2">
            <span>{template.name}</span>
            {rule && !template.role ? <span className="text-sm">Included by rule · {rule}</span> :
              <select name={`template:${template.id}`} defaultValue={template.role ?? ""} disabled={template.fixed}
                className="w-full rounded-lg border border-border bg-background p-2">
                <option value="">No link</option><option value="material">Material used</option><option value="output">Output made in-house</option>
              </select>}
          </label>;
        })}
        {!templates.length && <p className="text-sm">No processing templates yet. <Link className="underline"
          href={`/company/${slug}/operations/hq-station/processing?view=templates`}>Manage templates</Link></p>}
      </fieldset>
      <fieldset className="space-y-2 rounded-xl border border-border p-4">
        <legend className="px-1 font-medium">Planning setup</legend>
        <label className={field}>Restock lead time for this item (days)
          <input className={stationControl} name="lead_days" type="number" min="1" max="90" defaultValue={leadDays ?? ""}
            placeholder={summaryConfig?.restockDays ? `Group default: ${summaryConfig.restockDays}` : "Use group default"} />
        </label>
        <p className="font-medium">{groupName || "Product group"} · {stockUnit || "Stock unit"}</p>
        <p className="text-sm">ICC View Stock · {formSizeLabel(variant)} · {variant.brand.trim() || "No brand"}</p>
        <p className="text-sm">{summaryConfig?.substitutes ? "Replenishment can combine compatible stock in this group."
          : summaryConfig?.cardSubstitutes ? "Replenishment can combine compatible items in the same choice."
            : "Replenishment is planned per item."}</p>
        {group && <Link className="inline-flex min-h-10 items-center underline"
          href={`/company/${slug}/operations/stock-planning?group=${group.id}`}>Stock summary settings for {group.name}</Link>}
      </fieldset>
      </section>
      <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-3 border-t border-border bg-background py-3">
        <button disabled={pending || groupSave.pending || changedMode} className={stationPrimary}>{pending ? "Saving…" : product ? "Save changes" : "Save product"}</button>
        {!product && <button type="submit" name="after_save" value="another_variant" className={stationSecondary}
          disabled={pending || groupSave.pending || changedMode}>Save &amp; add another variant</button>}
        <Link href={product ? `${inventory}/products` : inventory} className="inline-flex min-h-11 items-center px-3 underline">Cancel</Link>
      </div>
  </form>;
}
