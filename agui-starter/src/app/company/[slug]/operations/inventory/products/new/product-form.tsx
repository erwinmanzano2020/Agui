"use client";

import type { PlanningGroup } from "@/lib/db.types";
import type { ProductSupplyMethod, ProductTemplateChoice } from "@/lib/operations-processing.types";
import Link from "next/link";
import { useActionState, useRef, useState } from "react";
import { cardModes, pickerCardLabel, pickerVariantLabel, resolveCountingUnits, suggestedVariantName, type CountingUnitDraft } from "../../../catalog-guide";
import { stationControl, stationPrimary, stationSecondary } from "../../../station-dialog";
import type { CardMode, CatalogGroup, PickerSettings } from "../../../types";
import { saveProduct, updateProductGroup } from "./actions";

const card = "space-y-3 rounded-xl border border-border p-4";
const field = "block min-w-0 space-y-1 text-sm font-medium";
const optionModes = cardModes.map(({ value, label }) => <option key={value} value={value}>{label}</option>);

export function ProductForm({ slug, productId, inventory, groups, initialGroup, product, templates, supplyMethod, stockSummaries }: {
  templates: ProductTemplateChoice[]; supplyMethod: ProductSupplyMethod | null; stockSummaries: PlanningGroup[];
  slug: string; productId: string; inventory: string; groups: CatalogGroup[]; initialGroup?: CatalogGroup;
  product?: PickerSettings;
}) {
  const [state, action, pending] = useActionState(saveProduct.bind(null, slug, productId, product?.edit_version ?? null), {});
  const [groupId, setGroupId] = useState(initialGroup?.id ?? "");
  const [newGroup, setNewGroup] = useState({
    department: "", category: product?.category ?? "", group: product?.section ?? "",
  });
  const summaryConfig = stockSummaries.find((item) => item.id === groupId);
  const [variant, setVariant] = useState({
    brand: product?.brand ?? "", form: product?.form ?? "", pack_format: product?.pack_format ?? "",
    pack_size: product?.pack_size ?? "", pack_unit: product?.pack_unit ?? "",
  });
  const [mode, setMode] = useState<CardMode>(initialGroup?.card_by ?? "item");
  const [savedModes, setSavedModes] = useState<Record<string, CardMode>>({});
  const [groupSave, setGroupSave] = useState({ pending: false, message: "", error: false });
  const [name, setName] = useState(product?.name ?? "");
  const [sku, setSku] = useState(product?.sku ?? "");
  const [stockUnit, setStockUnit] = useState(product?.base_unit ?? "piece");
  const [whole, setWhole] = useState(product?.base_whole ?? true);
  const [rows, setRows] = useState<CountingUnitDraft[]>(() => product?.units.map((unit, index) => ({
    id: String(index + 1), label: unit.label, amount: unit.factor, of: "stock", whole: unit.whole,
  })) ?? []);
  const nextUnit = useRef(product?.units.length ?? 0);
  const group = groups.find((item) => item.id === groupId);
  const groupName = group?.name ?? newGroup.group.trim();
  const category = group?.category ?? newGroup.category.trim();
  const department = group?.department ?? newGroup.department.trim();
  const configuredMode = group ? savedModes[groupId] ?? group.card_by : mode;
  const changedMode = Boolean(group && configuredMode !== mode);
  const productName = name.trim() || suggestedVariantName(groupName, variant);
  const savedRows = rows.map((row) => ({ ...row, whole: whole || row.whole }));
  const { units, error: unitError } = resolveCountingUnits(stockUnit, whole, savedRows);
  const loose = variant.pack_format.trim().toLowerCase() === "loose";
  const cardLabel = pickerCardLabel(mode, groupName, variant);
  const departments = [...new Set(groups.map((item) => item.department).filter(Boolean))];
  const categories = [...new Set(groups.filter((item) => !department || item.department === department).map((item) => item.category))];

  function selectGroup(id: string) {
    setGroupId(id);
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
      : { ...current, [key]: value });
  }

  return <form action={action} className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,0.6fr)]">
    <div className="min-w-0 space-y-4">
      {state.error && <p role="alert" className="rounded-lg border border-border p-3 text-red-700 dark:text-red-300">{state.error}</p>}
      <fieldset disabled={pending || groupSave.pending} className={card}>
        <legend className="px-1 font-semibold">1. Where it belongs</legend>
        <label className={field}>Product group
          <select name="group_id" className={stationControl} value={groupId} onChange={(event) => selectGroup(event.target.value)}>
            <option value="">Create a product group</option>
            {groups.map((item) => <option key={item.id} value={item.id}>
              {[item.department, item.category, item.name].filter(Boolean).join(" / ")}
            </option>)}
          </select>
        </label>
        {group ? <input type="hidden" name="group_name" value={group.name} /> : <>
          <label className={field}>Department (optional)
            <input name="department" className={stationControl} list="catalog-departments" value={newGroup.department} maxLength={80}
              placeholder="e.g. Grocery or Meat" onChange={(event) => setNewGroup({ ...newGroup, department: event.target.value })} />
            <datalist id="catalog-departments">{departments.map((value) => <option key={value} value={value} />)}</datalist>
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={field}>Category
              <input name="category" className={stationControl} list="catalog-categories" value={newGroup.category} maxLength={80}
                placeholder="e.g. Grains & Beans" required onChange={(event) => setNewGroup({ ...newGroup, category: event.target.value })} />
              <datalist id="catalog-categories">{categories.map((value) => <option key={value} value={value} />)}</datalist>
            </label>
            <label className={field}>New group name
              <input name="group" className={stationControl} value={newGroup.group} maxLength={80}
                placeholder="e.g. Rice or Hotdogs" required onChange={(event) => setNewGroup({ ...newGroup, group: event.target.value })} />
            </label>
          </div>
        </>}
        <label className={field}>Show on picker cards
          <select name="card_by" className={stationControl} value={mode} onChange={(event) => {
            setMode(event.target.value as CardMode);
            setGroupSave({ pending: false, message: "", error: false });
          }}>{optionModes}</select>
        </label>
        <p className="text-sm">Use the first detail staff look for, like pack size for rice or brand for hotdogs. This setting applies to the whole group.</p>
        {changedMode && <button type="button" className={stationSecondary} onClick={saveGroupMode}>Save group setting</button>}
        {groupSave.message && <p role={groupSave.error ? "alert" : "status"} className="text-sm">{groupSave.message}</p>}
      </fieldset>

      <fieldset disabled={pending} className={card}>
        <legend className="px-1 font-semibold">2. Identify this variant</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {([
            ["brand","Brand","e.g. Tender Juicy (blank for no brand)",80],
            ["form","Form / variety / grade","e.g. Sliced #5, Jasmine, or Medium",80],
            ["pack_format","Pack format","e.g. Sack, Pack, or Loose",30],
          ] as const).map(([key,label,placeholder,maxLength]) => (
            <label key={key} className={field}>{label}
              <input name={key} className={stationControl} value={variant[key]} maxLength={maxLength} placeholder={placeholder}
                onChange={(event) => editVariant(key,event.target.value)} />
            </label>
          ))}
          {!loose && <div className="grid grid-cols-[2fr_1fr] gap-2">
            <label className={field}>Pack size
              <input name="pack_size" className={stationControl} inputMode="decimal" value={variant.pack_size} maxLength={11}
                placeholder="e.g. 25" onChange={(event) => editVariant("pack_size",event.target.value)} />
            </label>
            <label className={field}>Size unit
              <input name="pack_unit" className={stationControl} value={variant.pack_unit} maxLength={15}
                placeholder="e.g. kg" onChange={(event) => editVariant("pack_unit",event.target.value)} />
            </label>
          </div>}
        </div>
        <p className="text-sm">Pack size describes one pack. Leave it blank for loose stock or items counted individually, such as eggs.</p>
        <label className={field}>Display name (optional)
          <input name="name" value={name} className={stationControl} maxLength={120} readOnly={product?.name_editable === false}
            placeholder={suggestedVariantName(groupName,variant) || "Generated from the details above"}
            onChange={(event) => setName(event.target.value)} />
        </label>
        {product?.name_editable === false && <p className="text-sm">This name comes from the shared catalog. You can edit this workspace’s group, SKU, and counting units.</p>}
        <label className={field}>SKU (optional)
          <input name="sku" className={stationControl} maxLength={50} value={sku} placeholder="e.g. RICE-JAS-25"
            onChange={(event) => setSku(event.target.value)} />
        </label>
      </fieldset>

      <fieldset disabled={pending} className={card}>
        <legend className="px-1 font-semibold">3. How you count it</legend>
        <label className={field}>Stock unit
          <input name="unit" value={stockUnit} maxLength={30} placeholder="e.g. piece, sack, or kg" className={stationControl} readOnly={Boolean(product)}
            required onChange={(event) => setStockUnit(event.target.value)} />
        </label>
        {product && <p className="text-sm">Stock unit is fixed. You can add or change how staff count packs and cases below.</p>}
        <label className="flex min-h-10 items-center gap-2 text-sm">
          <input type="checkbox" name="stock_whole" checked={whole} onChange={(event) => setWhole(event.target.checked)} />
          Count in whole numbers (turn off for weight or other fractions)
        </label>
        <h2 className="font-semibold">Counting units (optional)</h2>
        <p className="text-sm">For eggs, add Tray with 30 pieces first. Then add Case with 12 trays. Agui calculates 360 pieces per case.</p>
        {rows.map((row, index) => <div key={row.id} className="space-y-2 rounded-lg border border-border p-3">
          <div className="grid gap-2 sm:grid-cols-3">
            <label className={field}>Unit {index + 1} name
              <input className={stationControl} value={row.label} maxLength={30} placeholder="e.g. Tray" onChange={(event) => editUnit(row.id,{ label: event.target.value })} />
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
        <legend className="px-1 font-medium">Stock summary preview</legend>
        <p className="font-medium">{groupName || "Product group"} · {stockUnit || "Stock unit"}</p>
        <p className="text-sm">{summaryConfig?.breakdown === "form" ? variant.form || "Form or size"
          : summaryConfig?.breakdown === "variant" ? productName || "Variant" : variant.brand || "Brand"}
          {" · "}{summaryConfig?.substitutes ? "Shared group coverage when units match" : "Days left tracked per variant"}</p>
        {group && <Link className="inline-flex min-h-10 items-center underline"
          href={`/company/${slug}/operations/stock-planning?group=${group.id}`}>Stock summary settings for {group.name}</Link>}
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={pending || groupSave.pending || changedMode} className={stationPrimary}>{pending ? "Saving…" : product ? "Save changes" : "Save product"}</button>
        <Link href={product ? `${inventory}/products` : inventory} className="inline-flex min-h-11 items-center px-3 underline">Cancel</Link>
      </div>
    </div>

    <aside className={card + " lg:sticky lg:top-4"} aria-label="Live product preview">
      <h2 className="font-semibold">Live preview</h2>
      <p className="text-sm">{[department, category || "Category", groupName || "Product group"].filter(Boolean).join(" → ")}</p>
      <div className="rounded-lg border border-border p-3">
        <p className="text-sm">Picker card</p>
        <p className="break-words font-semibold">{cardLabel || "Product group"}</p>
      </div>
      <div className="space-y-1">
        <p className="text-sm">Choice beside the keypad</p>
        <p className="break-words font-semibold">{pickerVariantLabel(mode, { ...variant, name: productName }) || "Product variant"}</p>
      </div>
      {productName && <p className="break-words text-sm">Catalog name · {productName}</p>}
      {units.map((unit) => <p key={unit.label} className="text-sm">1 {unit.label} = {unit.factor} {stockUnit}</p>)}
    </aside>
  </form>;
}
