import assert from "node:assert/strict";
import test from "node:test";
import type { OperationsMovementLine } from "@/lib/db.types";
import { movementPeriods } from "../inventory/movement-periods";
import { indexColumn, missingWeight, parseKind, reportColumns, stockBranch, stockMembers, type Report } from "./stock-report";

const now = new Date("2026-12-28T09:00:00+08:00");
const { windows } = movementPeriods(now, {});
function line(id: string, at: string): OperationsMovementLine {
  return { item: { id, name: id, groupId: "hamleg", group: "Hamleg", brand: id, form: "Buo", category: "Pork",
    line: null, packSize: null, packUnit: null, packFormat: null },
    quantity: 2, unit: "box", reference: "shipment", weightG: null, label: "Dispatch", context: null, at };
}
const report: Report = { windows, kind: "send", records: { send: [
  line("A", "2026-12-21T09:00:00+08:00"), line("A", "2026-12-21T08:59:59+08:00"),
  line("B", "2026-12-21T00:00:00+08:00"), line("B", "2026-12-20T23:59:59+08:00"),
] } };

test("stock scope intersects both branch lists and rejects explicit unknown or disallowed branches", () => {
  const a = { id: "1", name: "HQ" }, b = { id: "2", name: "B" };
  assert.equal(stockBranch([b,a], [a,b]), a);
  assert.equal(stockBranch([a,b], [b]), b);
  assert.equal(stockBranch([a], [a,b], b.id), undefined);
  assert.equal(stockBranch([a,b], [a], b.id), undefined);
  assert.equal(stockBranch([a,b], [b], "other"), undefined);
  assert.equal(stockBranch([], [b]), undefined);
});

test("summary distinguishes empty, missing and matched reports at the same Manila cutoff", () => {
  const members = stockMembers([], new Map(), report);
  const [received, sent, , weekday] = reportColumns(report, "summary");
  assert.equal(indexColumn(report, received), null);
  assert.deepEqual(indexColumn(report, sent)!(members), []);
  assert.deepEqual(indexColumn(report, weekday)!(members).map(l=>l.item.id), ["A","B"]);
  assert.equal(indexColumn(report, weekday)!([members[0]]).length, 1);
  assert.equal(indexColumn(report, reportColumns(report,"movements")[3])!(members).length, 3);
  assert.equal(reportColumns(report,"planning").length, 0);
});

test("historical items remain unique with unknown stock and weight pending applies only to outstanding boxes", () => {
  const members = stockMembers([], new Map(), report);
  assert.equal(members.length, 2);
  assert.equal(members[0].item.available, null);
  assert.equal(members[0].catalog?.section, "Hamleg");
  const weights = { A: { availableKg:null, fixedKg:null, dailyKg:null } };
  assert.equal(missingWeight(members[0], weights), false);
  members[0].item.available = 2;
  assert.equal(missingWeight(members[0], weights), true);
  assert.equal(missingWeight(members[0], { A: {...weights.A, availableKg:45} }), false);
  assert.equal(stockMembers([members[0].item], new Map(), report).length, 2);
});

test("custom date ranges change movements only and unsupported kinds default to sent", () => {
  const dates = movementPeriods(now, {from:"2026-12-14",to:"2026-12-20",compareFrom:"2026-12-07",compareTo:"2026-12-13"});
  const custom = {...report, windows:dates.windows, kind:parseKind("output")};
  assert.equal(parseKind("constructor"), "send");
  assert.deepEqual(reportColumns(custom,"movements").map(c=>[c.period.id,c.kind]), [["selected","output"],["comparison","output"]]);
  assert.deepEqual(reportColumns(custom,"summary"), reportColumns(report,"summary"));
});
