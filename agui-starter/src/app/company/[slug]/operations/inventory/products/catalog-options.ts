import type { CatalogChoice } from "@/lib/db.types";
import type { CatalogGroup, PickerSettings } from "../../types";

export const catalogOptionKinds = [
  ["unit", "Units"], ["department", "Departments"], ["category", "Categories"],
  ["brand", "Brands"], ["product_line", "Product lines"], ["form", "Variants"],
] as const satisfies ReadonlyArray<readonly [CatalogChoice["kind"], string]>;

const defaultUnits = ["Box", "Piece", "kg", "g", "Case", "Tray", "Sack", "Pack", "Bag", "Liter", "mL", "Unit"];
const unitAliases: Record<string, string> = {
  pc: "piece", pcs: "piece", pieces: "piece", boxes: "box", kgs: "kg", kilogram: "kg", kilograms: "kg",
  grams: "g", gram: "g", cases: "case", trays: "tray", sacks: "sack", packs: "pack", bags: "bag",
};

export function optionValues(values: (string | null | undefined)[], selected = "", unit = false) {
  const labels = new Map<string, string>();
  for (const value of [selected, ...values]) {
    const trimmed = value?.trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    const key = unit ? unitAliases[lower] ?? lower : lower;
    if (!labels.has(key)) labels.set(key, trimmed);
  }
  return [...labels.values()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

export function catalogOptions(saved: CatalogChoice[], groups: CatalogGroup[], products: PickerSettings[]) {
  const keyFor = ({ kind, parent, label }: CatalogChoice) => JSON.stringify([kind, parent, label.toLowerCase()]);
  const entries = new Map(saved.map((entry) => [keyFor(entry), entry]));
  const add = (kind: CatalogChoice["kind"], label?: string | null, parent = "") => {
    if (!label?.trim()) return;
    const entry = { kind, parent: parent.trim().toLowerCase(), label: label.trim() };
    const key = keyFor(entry);
    if (!entries.has(key)) entries.set(key, entry);
  };
  defaultUnits.forEach((label) => add("unit", label));
  for (const group of groups) {
    add("department", group.department);
    add("category", group.category, group.department);
  }
  for (const product of products) {
    add("brand", product.brand);
    add("product_line", product.product_line);
    add("form", product.form);
    add("unit", product.base_unit);
    add("unit", product.pack_unit);
    product.units.forEach((unit) => add("unit", unit.label));
  }
  return [...entries.values()];
}

export function choicesFor(entries: CatalogChoice[], kind: CatalogChoice["kind"], parent = "", selected = "") {
  return optionValues(entries.filter((entry) => !entry.archived && entry.kind === kind && entry.parent === parent.trim().toLowerCase())
    .map((entry) => entry.label), selected, kind === "unit");
}
