import type { OperationsMovementLine } from "@/lib/db.types";
import { formatUnitLabel } from "../quantity-format";
import type { MovementWindow } from "./movement-periods";
import { matchesInventory } from "../inventory-summary";

export function matchingMovements(records: OperationsMovementLine[], query: string, category: string) {
  return records.filter(({ item }) => matchesInventory(item, query, category));
}

export function recordsInPeriod(records: OperationsMovementLine[], period: MovementWindow) {
  const start = Date.parse(period.start), end = Date.parse(period.end);
  return records.filter(({ at }) => Date.parse(at) >= start && Date.parse(at) < end);
}

export function movementAmounts(records: OperationsMovementLine[], compare: OperationsMovementLine[] = []) {
  const values = new Map<string, { amount: number; unit: string; pack: string }>();
  for (const [entries, direction] of [[records, 1], [compare, -1]] as const) {
    for (const { item, unit, quantity } of entries) {
      const base = formatUnitLabel(unit, 1);
      const pack = item.packSize != null && item.packUnit ? `${item.packSize} ${item.packUnit.toLowerCase()}` : "";
      const key = JSON.stringify([base.toLowerCase(), pack, item.packFormat?.trim().toLowerCase() ?? ""]);
      const total = values.get(key) ?? { amount: 0, unit: base, pack };
      total.amount += direction * Math.round(quantity * 1000);
      values.set(key, total);
    }
  }
  return [...values.values()].map((value) => ({ ...value, amount: value.amount / 1000 }));
}
