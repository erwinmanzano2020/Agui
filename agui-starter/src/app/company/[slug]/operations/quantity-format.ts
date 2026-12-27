import type { PickerProduct } from "./types";

type QuantityProduct = Pick<PickerProduct, "unit" | "units">;
type Unit = { code: string; label: string; whole: boolean; factor?: number };
export type StockLine = { product: PickerProduct; entries: Record<string, string>; boxWeightsG?: number[]; unweighedBoxes?: number; countedWeightG?: number };
export type StockAvailability = ReadonlyMap<string, { quantity: number; unit: string }>;

export function productUnits(product: QuantityProduct): Unit[] {
  return product.units.length ? [...product.units].sort((a, b) =>
    (b.factor ?? 1) - (a.factor ?? 1) || Number(a.label === product.unit) - Number(b.label === product.unit) || a.label.localeCompare(b.label))
    : [{ code: "base", label: product.unit, whole: false, factor: 1 }];
}

function unitSuffix(label: string, amount: number) {
  return Math.abs(amount) === 1 ? "" : /^(box)$/i.test(label) ? "es"
    : /^(case|tray|piece|bag|sack|pack|retail pack)$/i.test(label) ? "s" : "";
}

export function formatUnitLabel(label: string, amount: number) {
  const key = label.trim().toLowerCase();
  const normalized = /^(pc|pcs|piece|pieces)$/.test(key) ? "piece"
    : /^(kg|kgs|kilogram|kilograms)$/.test(key) ? "kg"
    : /^(box|boxes)$/.test(key) ? "box"
    : /^(case|cases|tray|trays|sack|sacks|pack|packs|bag|bags|retail pack|retail packs)$/.test(key)
      ? key.replace(/s$/, "") : label;
  return normalized + unitSuffix(normalized, amount);
}

export const formatNetKg = (grams: number) => `${number.format(grams / 1000)} kg`;

export function parseNetKg(value: string) {
  const trimmed = value.trim();
  return /^\d{1,11}(?:\.\d{1,3})?$/.test(trimmed) ? Math.round(Number(trimmed) * 1000) : null;
}

export function postingStockLine({ product, entries, boxWeightsG, unweighedBoxes }: StockLine) {
  return {
    product: product.id, entries,
    ...(unweighedBoxes === undefined ? {} : { unweighed_boxes: unweighedBoxes }),
    ...(boxWeightsG ? { box_weights_g: boxWeightsG } : {}),
    ...(product.boxWeight?.mode === "fixed" ? { fixed_box_g: product.boxWeight.fixed_g } : {}),
  };
}

export function quantityParts({ product, entries }: StockLine) {
  return productUnits(product).filter((unit) => entries[unit.code])
    .map((unit) => `${entries[unit.code]} ${formatUnitLabel(unit.label, Number(entries[unit.code]))}`);
}

export function netWeightLabel({ product, entries, boxWeightsG }: StockLine) {
  const grams = boxWeightsG?.reduce((sum, weight) => sum + weight, 0) ??
    (product.boxWeight?.fixed_g ? product.boxWeight.fixed_g * productUnits(product).reduce((sum, unit) =>
      sum + Number(entries[unit.code] || 0) * (unit.factor ?? 1), 0) : 0);
  return grams > 0 ? formatNetKg(grams) : null;
}

export function countingTotal({ product, entries }: StockLine) {
  const units = productUnits(product);
  if (!units.some((unit) => entries[unit.code] && (unit.factor ?? 1) > 1)) return null;
  const base = units.reduce((sum, unit) => sum + Number(entries[unit.code] || 0) * (unit.factor ?? 1), 0);
  return number.format(base) + " " + formatUnitLabel(product.unit, base);
}

export function progressLabel(weight: PickerProduct["boxWeight"]) {
  if (!weight) return null;
  if (weight.available_g != null) return formatNetKg(weight.available_g) + " net";
  if (!weight.pending_boxes) return "Weight incomplete";
  return (weight.known_g ? formatNetKg(weight.known_g) + " recorded · " : "")
    + number.format(weight.pending_boxes) + " " + formatUnitLabel("box", weight.pending_boxes) + " unweighed";
}

export function showQuantities(line: StockLine) {
  return [quantityParts(line).join(" + "), netWeightLabel(line) ?? countingTotal(line)].filter(Boolean).join(" · ");
}

const number = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 3 });

function countedStock(product: QuantityProduct, quantity: number, stockUnit: string) {
  let remainder = Math.round(quantity * 1000);
  const parts: { amount: number; unit: string }[] = [];
  for (const unit of productUnits(product)) {
    if (!unit.factor || unit.factor <= 1) continue;
    const factor = Math.round(unit.factor * 1000);
    const count = Math.floor(remainder / factor);
    if (!count) continue;
    parts.push({ amount: count, unit: unit.label });
    remainder -= count * factor;
  }
  if (remainder) parts.push({ amount: remainder / 1000, unit: stockUnit });
  return parts;
}

export function formatStockQuantity(product: QuantityProduct, quantity: number, unit: string) {
  const parts = quantity > 0 && formatUnitLabel(unit, 1) === formatUnitLabel(product.unit, 1)
    ? countedStock(product, quantity, unit) : [{ amount: quantity, unit }];
  return parts.map(({ amount, unit: label }) => `${number.format(amount)} ${formatUnitLabel(label, amount)}`).join(" · ");
}

export function describeAvailable(product: PickerProduct, stock: StockAvailability) {
  const item = stock.get(product.id);
  if (!item || item.quantity <= 0) return "Out of stock";
  return formatStockQuantity(product, item.quantity, item.unit) + " available";
}
