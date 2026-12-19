import type { CardMode, PickerProduct } from "./types";
import { formatUnitLabel } from "./quantity-format";

export const cardModes: { value: CardMode; label: string }[] = [
  { value: "item", label: "Product group" },
  { value: "brand", label: "Brand" },
  { value: "form", label: "Form / Size" },
  { value: "pack", label: "Pack size / Loose" },
];

type VariantLabels = {
  brand?: string | null;
  product_line?: string | null;
  form?: string | null;
  pack_format?: string | null;
  pack_size?: string | number | null;
  pack_unit?: string | null;
};

export function packSizeLabel(variant: VariantLabels) {
  if (variant.pack_size && variant.pack_unit) return `${variant.pack_size} ${variant.pack_unit}`;
  return variant.pack_format || "No fixed pack size";
}

export function stockVariantLabel(item: VariantLabels & Pick<PickerProduct, "unit" | "name" | "section" | "caption">, hasQuantity: boolean) {
  const unit = formatUnitLabel(item.unit, 1).trim().toLowerCase();
  const descriptive = (label: string | null | undefined) =>
    label && (!hasQuantity || formatUnitLabel(label, 1).trim().toLowerCase() !== unit);
  const hasSize = Boolean(item.pack_size && item.pack_unit);
  const size = hasSize ? packSizeLabel(item) : "";
  const pack = hasSize || descriptive(item.pack_format) ? item.pack_format : "";
  return [...new Set([item.form, size, pack].filter(Boolean))].join(" · ")
    || (descriptive(item.caption) ? item.caption : null) || (item.name !== item.section ? item.name : "—");
}

export function formSizeLabel(variant: VariantLabels) {
  const form = variant.form?.trim();
  const size = variant.pack_size && variant.pack_unit ? packSizeLabel(variant)
    : variant.pack_format?.trim().toLowerCase() === "loose" ? "Loose" : "";
  return [...new Set([form, size].filter(Boolean))].join(" · ") || "Standard";
}

export function pickerCardLabel(mode: CardMode, group: string, variant: VariantLabels) {
  if (mode === "brand") return variant.brand || "No brand";
  if (mode === "form") return formSizeLabel(variant);
  if (mode === "pack") return packSizeLabel(variant);
  return group;
}

export function suggestedVariantName(group: string, variant: VariantLabels) {
  const line = variant.product_line?.trim();
  if (line) {
    const form = variant.form?.trim();
    const title = [variant.brand?.trim(), form?.toLowerCase() === "standard" ? "" : form, line].filter(Boolean).join(" ");
    const size = variant.pack_size && variant.pack_unit ? packSizeLabel(variant) : "";
    return [title, size].filter(Boolean).join(" · ");
  }
  const pack = variant.pack_size && variant.pack_unit
    ? [variant.pack_size, variant.pack_unit, variant.pack_format].filter(Boolean).join(" ")
    : variant.pack_format;
  return [variant.brand, group, variant.form, pack].filter(Boolean).join(" · ");
}

export function pickerVariantLabel(mode: CardMode, variant: VariantLabels & { name: string }) {
  const details = [
    mode !== "brand" && variant.brand,
    variant.product_line?.trim(),
    mode !== "form" && variant.form,
    mode !== "pack" && mode !== "form" && (variant.pack_format || variant.pack_size) && packSizeLabel(variant),
    (mode === "form" || (mode === "pack" && variant.pack_size)) && variant.pack_format,
  ].filter(Boolean);
  return details.join(" · ") || variant.name;
}

export type UnitCodes = { sku: string; barcode: string };
export type CountingUnitDraft = { id: string; label: string; amount: string; of: string; whole: boolean } & Partial<UnitCodes>;
type SavedUnit = { label: string; factor: string; whole: boolean };

export function resolveCountingUnits(stockUnit: string, stockWhole: boolean, rows: CountingUnitDraft[]) {
  const conversions = new Map([["stock", 1]]);
  const labels = new Set([stockUnit.trim().toLowerCase()]);
  const units: SavedUnit[] = [];
  for (const row of rows) {
    const label = row.label.trim();
    if (!label || conversions.has(row.id) || labels.has(label.toLowerCase()) || !/^\d{1,7}(?:\.\d{1,3})?$/.test(row.amount.trim())) {
      return { units, error: "Give every counting unit a unique name and enter a positive amount." };
    }
    const factor = Number(row.amount) * (conversions.get(row.of) ?? 0);
    const rounded = Math.round(factor * 1000);
    if (factor <= 0 || factor > 1_000_000 || Math.abs(factor * 1000 - rounded) > 0.000001 ||
      (stockWhole && (rounded % 1000 !== 0 || !row.whole))) {
      return { units, error: "Choose a valid counting unit. Conversions allow up to 3 decimal places, or whole numbers for whole stock." };
    }
    labels.add(label.toLowerCase());
    conversions.set(row.id, rounded / 1000);
    units.push({ label, factor: String(rounded / 1000), whole: row.whole });
  }
  return { units, error: "" };
}
