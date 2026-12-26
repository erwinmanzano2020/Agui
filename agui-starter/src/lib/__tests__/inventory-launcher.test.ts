import assert from "node:assert/strict";
import { it } from "node:test";
import { badgeSummary, planningAlertCounts, type LauncherAlert } from "@/app/company/[slug]/launcher-alerts";
import type { PlanningProduct } from "@/lib/db.types";

it("distinguishes immediate shortages from later ones and avoids double counting", () => {
  const product: PlanningProduct = { id: "one", name: "Packs", sku: null, unit: "pack",
    available: 1, mixed: false, dailyUse: 2, usageDays: 14, supply: [] };
  assert.deepEqual(planningAlertCounts({ today: "2026-12-12", products: [
    product, { ...product, id: "two", available: 8 }, { ...product, id: "three", available: 30 },
  ] }), { urgent: 1, pending: 1 });
});

it("alerts once for each out-of-stock product even without a usage forecast", () => {
  const product: PlanningProduct = { id: "no-history", name: "Packs", sku: null, unit: "pack",
    available: 0, mixed: false, dailyUse: null, usageDays: 0, supply: [] };
  assert.deepEqual(planningAlertCounts({ today: "2026-12-12", products: [
    product, { ...product, id: "no-use", dailyUse: 0 },
    { ...product, id: "also-short", dailyUse: 2 }, { ...product, id: "in-stock", available: 1 },
    { ...product, id: "mixed", mixed: true, available: null },
  ] }), { urgent: 3, pending: 1 });
});

it("keeps a single badge across counts and planning, and escalates its color when urgent", () => {
  const pending: LauncherAlert = { app: "counts", count: 2, level: "pending", href: "/count", label: "counts", branch: "HQ" };
  assert.equal(badgeSummary([]).total, 0);
  assert.equal(badgeSummary([pending]).level, "pending");
  assert.deepEqual(badgeSummary([pending, { ...pending, app: "planning", level: "urgent", count: 1 }]),
    { total: 3, level: "urgent", label: "1 urgent, 2 pending" });
});
