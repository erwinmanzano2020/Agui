import assert from "node:assert/strict";
import { test } from "node:test";
import type { OperationsMovementLine, PlanningGroup, PlanningProduct } from "@/lib/db.types";
import type { PickerProduct } from "./types";
import { catalogHierarchy } from "./catalog-hierarchy";
import { movementPeriods } from "./inventory/movement-periods";
import { matchingMovements, movementAmounts, recordsInPeriod } from "./inventory/movement-summary";
import { planningAlertCounts } from "../launcher-alerts";
import { summarizeStockAttention } from "./stock-planning/forecast";
import { planningCoverage, summarizePlanning } from "./stock-planning/planning-summary";

const a = { id: "aurora", name: "Hamleg Aurora Buo", groupId: "hamleg", group: "Hamleg",
  category: "Pork", brand: "Aurora", line: null, form: "Buo", packSize: 15, packUnit: "kg", packFormat: "Box" };
const b = { ...a, id: "ajc", name: "Hamleg AJC Buo", brand: "AJC" };

test("catalog grouping nests Hamleg forms and keeps single-brand choices short", () => {
  const entries = [
    { id: a.id, name: a.name, section: "Hamleg", group_id: "hamleg", form: "Buo", brand: "Aurora", card_by: "form" as const },
    { id: b.id, name: b.name, section: "Hamleg", group_id: "hamleg", form: "Buo", brand: "AJC", card_by: "form" as const },
    { id: "sliced", name: "Hamleg Aurora Slice #3", section: "Hamleg", group_id: "hamleg", form: "Slice #3", brand: "Aurora", card_by: "form" as const },
    { id: "jowls", name: "Jowls Frescos", section: "Jowls", group_id: "jowls", brand: "Frescos", card_by: "brand" as const },
  ];
  const [hamleg, jowls] = catalogHierarchy(entries, (item) => item);
  assert.deepEqual(hamleg.children.map(({ label }) => label), ["Buo", "Sliced #3"]);
  assert.deepEqual(hamleg.children[0].children.map(({ label }) => label), ["Aurora", "AJC"]);
  assert.deepEqual(jowls.children.map(({ label, children }) => [label, children.length]), [["Frescos", 0]]);
});

test("verified kg pools different boxes for coverage and respects substitution and missing history", () => {
  const members = [a, b].map(({ id }) => ({ item: { id, unit: "Box", available: 5, dailyUse: 1, supply: [] } as unknown as PlanningProduct }));
  const group: PlanningGroup = { id: "hamleg", name: "Hamleg", category: "Pork", substitutes: false,
    breakdown: "form", restockDays: 2, bufferDays: 1 };
  const weights = { aurora: { availableKg: 75, dailyKg: 12, fixedKg: 15 }, ajc: { availableKg: 62, dailyKg: 8, fixedKg: null } };
  const overall = summarizePlanning(members, group, "2026-12-21", weights, true);
  assert.deepEqual([overall.unit, overall.available, overall.days, overall.minimum], ["kg", 137, 6.85, null]);
  assert.equal(summarizePlanning(members, { ...group, substitutes: true }, "2026-12-21", weights, true).maximum, 100);
  assert.equal(summarizePlanning(members, group, "2026-12-21",
    { ...weights, ajc: { ...weights.ajc, dailyKg: null } }, true).days, null);
  const cardGroup = { ...group, cardSubstitutes: true, basis: "kg" as const };
  assert.equal(summarizePlanning(members, cardGroup, "2026-12-21", weights, true).maximum, null);
  assert.equal(summarizePlanning(members, cardGroup, "2026-12-21", weights, true, {}, true).maximum, 100);
  assert.equal(summarizePlanning(members, cardGroup, "2026-12-21", weights, true, { aurora: 4 }, true).maximum, null);
});

test("same weekday uses the same Manila cutoff and calendar periods end exclusively", () => {
  const now = new Date("2026-12-21T02:00:00Z");
  const { windows, error } = movementPeriods(now, { from: "2026-12-19", to: "2026-12-21",
    compareFrom: "2026-12-12", compareTo: "2026-12-14" });
  assert.equal(error, undefined);
  const byId = new Map(windows.map((period) => [period.id, period]));
  assert.equal(byId.get("weekday")?.end, "2026-12-14T02:00:00.000Z");
  assert.equal(byId.get("week")?.start, "2026-12-14T00:00:00+08:00");
  assert.equal(byId.get("month")?.end, "2026-12-01T00:00:00+08:00");
  assert.equal(byId.get("selected")?.end, now.toISOString());
  assert.ok(movementPeriods(now, { from:"2026-12-01", to:"2026-12-22" }).error);
  assert.ok(movementPeriods(now, { from:"2026-11-01", to:"2026-12-04", compareFrom:"2026-11-01", compareTo:"2026-11-30" }).error);
});

test("period cells use the same ledger lines and keep different box packs separate", () => {
  const record = (item: OperationsMovementLine["item"], quantity: number, at: string): OperationsMovementLine => ({
    reference: item.id, label: "Sent", context: null, weightG: null, at, quantity, item, unit: "Box",
  });
  const first = record(a, 2, "2026-12-21T01:59:59Z");
  const otherPack = record({ ...b, packSize: 20 }, 3, "2026-12-21T01:01:00Z");
  const cutoff = record(b, 5, "2026-12-21T02:00:00Z");
  const now = new Date("2026-12-21T02:00:00Z");
  const current = movementPeriods(now, {}).windows[0];
  const [row] = catalogHierarchy([first, otherPack, cutoff], ({ item }) => ({
    id: item.id, name: item.name, section: item.group ?? item.name, group_id: item.groupId,
  }));
  const detail = recordsInPeriod(row.members, current);
  assert.deepEqual(detail, [first, otherPack]);
  assert.deepEqual(movementAmounts(detail).map((entry) => entry.amount), [2,3]);
  assert.deepEqual(movementAmounts(detail, [first]).map((entry) => entry.amount), [0,3]);
});

test("group Days Left and restock targets require compatible substitutes and complete stock", () => {
  const group: PlanningGroup = { id: "hamleg", name: "Hamleg", category: "Pork", substitutes: true,
    breakdown: "form", restockDays: 2, bufferDays: 1 };
  const member = (product: typeof a, available: number | null, dailyUse: number) => ({
    item: { id: product.id, name: product.name, unit: "Box", available, dailyUse, mixed: false, supply: [] } as unknown as PlanningProduct,
    catalog: { id: product.id, name: product.name, section: "Hamleg", group_id: "hamleg", unit: "Box",
      category: product.category, form: product.form, pack_size: product.packSize, pack_unit: product.packUnit,
      units: [{ code: "base", label: "Box", whole: true }] } as unknown as PickerProduct,
  });
  const today = "2026-12-21";
  const members = [member(a,5,2),member(b,3,1)];
  const row = summarizePlanning(members, group, today);
  assert.deepEqual([row.available,row.days,row.minimum,row.maximum,row.suggested], [8,8/3,9,15,7]);
  const separate = summarizePlanning(members, { ...group, substitutes:false }, today);
  assert.deepEqual([separate.available,separate.days,separate.maximum], [8,null,null]);
  const incomplete = summarizePlanning([member(a,5,2),member(b,null,1)], group, today);
  assert.equal(incomplete.available,null);
  const different = summarizePlanning([member(a,5,2),member({...b,packSize:20},3,1)], group, today);
  assert.equal(different.available,null);
});

test("Hamleg search narrows the hierarchy, comparisons and record drilldown before summing", () => {
  const movement = (item: OperationsMovementLine["item"], quantity: number, at: string): OperationsMovementLine => ({
    reference: item.id, label: "Sent", context: null, weightG: null, at, quantity, item, unit: "Box",
  });
  const day = "2026-12-21T01:00:00Z", prior = "2026-12-20T01:00:00Z";
  const results = matchingMovements([movement(a, 100, day), movement(b, 2, day), movement(b, 1, prior)], "ajc", "Pork");
  const [group] = catalogHierarchy(results, ({ item }) => ({ ...item, section: "Hamleg", group_id: "hamleg" }));
  const windows = movementPeriods(new Date("2026-12-21T02:00:00Z"), {}).windows;
  const today = recordsInPeriod(group.members, windows.find((w) => w.id === "today")!);
  const yesterday = recordsInPeriod(group.members, windows.find((w) => w.id === "yesterday")!);
  assert.deepEqual(today.map((line) => line.item.id), ["ajc"]);
  assert.equal(movementAmounts(today)[0].amount, 2);
  assert.equal(movementAmounts(today, yesterday)[0].amount, 1);
  assert.equal(matchingMovements(results, "", "Eggs").length, 0);
});

test("planning, Overview and launcher use verified kg and the chosen product basis", () => {
  const item: PlanningProduct = { id: a.id, name: a.name, sku: null, available: 10, dailyUse: 1, usageDays: 14,
    unit: "Box", mixed: false, supply: [] };
  const today = "2026-12-21";
  const catalog = [{ id: a.id, name: a.name, group_id: "hamleg", unit: "Box", units: [] }] as unknown as PickerProduct[];
  const group: PlanningGroup = { id: "hamleg", name: "Hamleg", category: "Pork", substitutes: false,
    breakdown: "form", restockDays: 7, bufferDays: 0 };
  const weights = { aurora: { fixedKg: null, availableKg: 100, dailyKg: 20 } };
  const calc = planningCoverage(catalog, [group], weights, {});
  assert.equal(calc(item, today).daysLeft, 5);
  assert.equal(calc(item, today).attention, true);
  assert.equal(summarizeStockAttention([item], today, calc).total, 1);
  assert.deepEqual(planningAlertCounts({ products: [item], today }, calc), { pending: 1, urgent: 0 });
  assert.equal(planningCoverage(catalog, [{ ...group, basis: "count" }], weights, {})(item, today).attention, false);
  assert.equal(planningCoverage(catalog, [group], { aurora: { ...weights.aurora, availableKg: null } }, {})(item, today).daysLeft, 10);
  assert.equal(planningCoverage(catalog, [group], {}, { aurora: 12 })(item, today).attention, true);
  const incoming = { ...item, supply: [{ matchesUnit: true, day: today, quantity: 2 }] } as PlanningProduct;
  assert.equal(calc(incoming, today).attention, true);
  assert.equal(planningCoverage(catalog, [group], { aurora: { ...weights.aurora, fixedKg: 20 } }, {})(incoming, today).attention, false);
});
