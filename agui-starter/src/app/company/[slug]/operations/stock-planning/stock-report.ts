import type { OperationsMovementLine, PlanningProduct, PlanningWeights } from "@/lib/db.types";
import type { PickerProduct } from "../types";
import type { Member } from "./planning-summary";
import type { MovementWindow } from "../inventory/movement-periods";
import { recordsInPeriod } from "../inventory/movement-summary";

export const movementKinds = {
  send: "Sent", receive: "Received", return: "Returned",
  processing: "Used in processing", output: "Processing output", count: "Count adjustments",
};
export type Kind = keyof typeof movementKinds;
export type Report = {
  windows: MovementWindow[];
  records: Partial<Record<Kind, OperationsMovementLine[]>>;
  kind: Kind;
  error?: string;
};
export type StockView = "summary" | "planning" | "movements";
export type Column = { title: string; period: MovementWindow; kind: Kind };
export const parseKind = (value?: string): Kind =>
  typeof value === "string" && Object.prototype.hasOwnProperty.call(movementKinds, value) ? value as Kind : "send";

type Branch = { id: string; name: string };
export function stockBranch(scope: Branch[], picker: {id: string}[], requested?: string) {
  const allowed = new Set(picker.map(b => b.id));
  const branches = scope.filter(b => allowed.has(b.id));
  if (requested) return branches.find(b => b.id === requested);
  return branches.find(b => b.name.trim().toLowerCase() === "hq") ?? branches[0];
}

export function reportColumns(report: Report, view: StockView): Column[] {
  if (view === "planning") return [];
  const { windows, kind } = report;
  if (view === "summary") return [
    { title: "Received today", period: windows[0], kind: "receive" },
    { title: "Sent today", period: windows[0], kind: "send" },
    { title: "Sent yesterday", period: windows[1], kind: "send" },
    { title: "Sent same day last week", period: windows[2], kind: "send" },
  ];
  return (windows.length > 5 ? windows.slice(5) : windows).map(period => ({ title: period.label, period, kind }));
}

// Only index posted lines once per visible period. A failed query is distinct from a successful empty window.
export function indexColumn(report: Report, column: Column) {
  const lines = report.records[column.kind];
  if (!lines) return null;
  const byItem = new Map<string, OperationsMovementLine[]>();
  for (const line of recordsInPeriod(lines, column.period)) {
    const list = byItem.get(line.item.id) ?? [];
    list.push(line);
    byItem.set(line.item.id, list);
  }
  return (members: Member[]) => members.flatMap(({ item }) => byItem.get(item.id) ?? [])
    .sort((a,b) => Date.parse(b.at) - Date.parse(a.at));
}

export function missingWeight(m: Member, weights: PlanningWeights) {
  const w = weights[m.item.id];
  return !!w && ((w.pendingBoxes ?? 0) > 0 || w.availableKg == null && (m.item.available ?? 0) > 0);
}

// Keep archived / movement-only items discoverable without assigning a zero balance.
export function stockMembers(products: PlanningProduct[], catalog: Map<string, PickerProduct>, report: Report) {
  const members: Member[] = products.map(item => ({ item, catalog: catalog.get(item.id) }));
  const seen = new Set(products.map(p => p.id));
  for (const records of Object.values(report.records)) for (const { item, unit } of records ?? []) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    members.push({
      item: { id: item.id, name: item.name, sku: null, available: null, unit, dailyUse: null, usageDays: 0, mixed: false, supply: [] },
      catalog: catalog.get(item.id) ?? { id: item.id, name: item.name, sku: null, caption: null, section_order: 0, unit, units: [],
        group_id: item.groupId, section: item.group || item.name, brand: item.brand, category: item.category ?? "",
        form: item.form, product_line: item.line, pack_size: item.packSize, pack_unit: item.packUnit, pack_format: item.packFormat },
    });
  }
  return members;
}
