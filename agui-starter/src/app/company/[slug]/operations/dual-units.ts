import type { OperationsMovementLine, PlanningWeights } from "@/lib/db.types";
import type { PickerProduct } from "./types";
import { formatNetKg, formatStockQuantity, formatUnitLabel, productUnits } from "./quantity-format";
import { movementAmounts } from "./inventory/movement-summary";
import type { Member, summarizePlanning } from "./stock-planning/planning-summary";

const number = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 3 });
const amount = (n: number, unit: string) => number.format(n) + " " + formatUnitLabel(unit, n);
const asBox = (unit: string) => formatUnitLabel(unit, 1) === "box";

function countLines(n: number, unit: string, catalogs: (PickerProduct | undefined)[], signed = false) {
  const sign = signed && n > 0 ? "+" : "";
  const base = sign + amount(n, unit);
  const first = catalogs[0];
  const signature = (p: PickerProduct) => JSON.stringify(productUnits(p).map((u) => [formatUnitLabel(u.label, 1), u.factor ?? 1]));
  if (!first || !catalogs.every((p) => p && formatUnitLabel(p.unit, 1) === formatUnitLabel(unit, 1)
    && signature(p) === signature(first))) return [base];
  const counted = formatStockQuantity(first, Math.abs(n), unit);
  if (counted === amount(Math.abs(n), unit)) return [base];
  return [n < 0 ? "−(" + counted + ")" : sign + counted, base];
}

export function movementLines(records: OperationsMovementLine[], catalog: Map<string, PickerProduct>, comparison?: OperationsMovementLine[]) {
  const all = [...records, ...(comparison ?? [])];
  if (!all.length) return ["0"];
  const amounts = movementAmounts(records, comparison);
  const sum = (fn: (line: OperationsMovementLine) => number) =>
    records.reduce((s, r) => s + fn(r), 0) - (comparison ?? []).reduce((s, r) => s + fn(r), 0);
  const boxes = all.every((r) => asBox(r.unit));
  const counted = boxes ? [((comparison && sum((r) => r.quantity) > 0) ? "+" : "") + amount(sum((r) => r.quantity), "box")]
    : amounts.length === 1 ? countLines(amounts[0].amount, amounts[0].unit, all.map((r) => catalog.get(r.item.id)), !!comparison)
    : [amounts.map(({ amount: n, unit, pack }) =>
      (comparison && n > 0 ? "+" : "") + amount(n, unit) + (pack ? " (" + pack + ")" : "")).join(" · ")];
  const grams = (line: OperationsMovementLine) => line.weightG ??
    (/^(kgs?|kilograms?)$/i.test(line.unit.trim()) ? line.quantity * 1000
      : /^(g|grams?)$/i.test(line.unit.trim()) ? line.quantity : null);
  if (all.some((line) => grams(line) == null)) {
    return boxes && all.some((line) => line.weightG != null) ? [...counted, "Weight incomplete"] : counted;
  }
  if (amounts.length === 1 && amounts[0].unit === "kg") return counted;
  const net = sum((line) => grams(line)!);
  return [...counted, (comparison && net > 0 ? "+" : "") + formatNetKg(net)];
}

export function planningLines(members: Member[], weights: PlanningWeights, summary: ReturnType<typeof summarizePlanning>) {
  const catalogs = members.map((m) => m.catalog);
  const { unit, useKg, available } = summary;
  const missing = summary.compatible ? "Stock incomplete" : "See breakdown";
  const ordinary = (n: number | null) => n === null ? [missing] : countLines(n, unit, catalogs);
  const boxes = members.every(({ item }) => !item.mixed && asBox(item.unit) && item.available !== null);
  if (!boxes || !members.some(({ item }) => weights[item.id])) return { stock: ordinary(available), target: ordinary };
  const count = members.reduce((v, { item }) => v + item.available!, 0);
  const config = members.map(({ item }) => weights[item.id]);
  const pending = config.reduce((v, w, index) => v + (w?.pendingBoxes ??
    (w?.availableKg == null ? members[index].item.available! : 0)), 0);
  const known = config.reduce((v, w) => v + (w?.availableKg ?? w?.knownKg ?? 0), 0);
  const stock = [amount(count, "box")];
  if (pending > 0) {
    stock.push((known ? amount(known, "kg") + " recorded · " : "") + amount(pending, "box") + " unweighed");
  } else if (config.every((w) => w?.availableKg != null)) stock.push(amount(known, "kg"));
  const fixed = config[0]?.fixedKg && config.every((w) => w?.fixedKg === config[0].fixedKg) ? config[0].fixedKg : null;
  const kgPerBox = fixed ?? (pending === 0 && count > 0 && known > 0 && config.every((w) => w?.availableKg != null) ? known / count : null);
  function target(value: number | null) {
    if (value === null || !kgPerBox) return ordinary(value);
    if (!useKg) return [amount(value, "box"), (fixed ? "" : "≈ ") + amount(value * kgPerBox, "kg")];
    const exact = value / kgPerBox;
    const rounded = Math.ceil(exact - 1e-9);
    return [(fixed && Math.abs(rounded - exact) < 1e-9 ? "" : "≈ ") + amount(rounded, "box"), amount(value, "kg")];
  }
  return { stock, target };
}
