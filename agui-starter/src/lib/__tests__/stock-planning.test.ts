import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { PlanningProduct, PlanningSupply } from "@/lib/db.types";
import { formSizeLabel, pickerCardLabel, pickerVariantLabel, stockVariantLabel } from "@/app/company/[slug]/operations/catalog-guide";
import { formatStockQuantity, productUnits } from "@/app/company/[slug]/operations/quantity-format";
import { countOpenBatches, projectCoverage, recommendStock, summarizeStockAttention } from "@/app/company/[slug]/operations/stock-planning/forecast";

const today = "2026-12-12";
const product: PlanningProduct = { id: "product", name: "Packs", sku: null, unit: "pack",
  available: 60, mixed: false, dailyUse: 12, usageDays: 14, supply: [] };
const delivery = (day: string, quantity: number): PlanningSupply => ({
  id: day, kind: "delivery", day, label: "Supplier", quantity, unit: "pack", matchesUnit: true,
});

describe("stock planning coverage", () => {
  it("counts open batches once across multiple output choices", () => {
    assert.equal(countOpenBatches([]), 0);
    assert.equal(countOpenBatches([
      { id: "1", name: "Repack", output: "a" },
      { id: "1", name: "Repack", output: "b" },
      { id: "2", name: "Repack", output: null },
    ]), 2);
  });

  it("counts each item once on Overview, even with overlapping warnings", () => {
    const overdue = delivery("2026-12-11", 10);
    const products = [
      { ...product, id: "empty", available: 0, supply: [overdue] },
      { ...product, id: "short", supply: [overdue] },
      { ...product, id: "late", available: 200, supply: [overdue] },
      { ...product, id: "mixed", mixed: true, available: null },
      { ...product, id: "conflict", supply: [{ ...overdue, matchesUnit: false }] },
      { ...product, id: "healthy", available: 200 },
    ];
    const summary = summarizeStockAttention(products, today);
    assert.equal(summary.total, products.filter((item) => projectCoverage(item, today).attention).length);
    assert.deepEqual(summary.reasons, {
      "Out of stock": 1, "Shortage forecast": 1, "Overdue supply": 1, "Check units": 2,
    });
    assert.equal(summarizeStockAttention([], today).total, 0);
  });

  it("uses available stock and flags a shortage before a late arrival", () => {
    const supply = delivery("2026-12-19", 100);
    const result = projectCoverage({ ...product, supply: [supply] }, today);
    assert.equal(result.daysLeft, 5);
    assert.equal(result.next, supply);
    assert.equal(result.shortage, 5);
  });

  it("counts multiple confirmed arrivals in order and flags a small delivery that cannot bridge a gap", () => {
    const result = projectCoverage({ ...product, supply: [delivery("2026-12-15", 6), delivery("2026-12-19", 50)] }, today);
    assert.equal(result.shortage, 5.5);
    assert.equal(projectCoverage({ ...product, supply: [delivery("2026-12-15", 60)] }, today).attention, false);
  });

  it("excludes overdue commitments and conflicting units from projection", () => {
    const supply = [delivery("2026-12-11", 100), { ...delivery("2026-12-12", 100), matchesUnit: false }];
    const result = projectCoverage({ ...product, supply }, today);
    assert.equal(result.next, null);
    assert.equal(result.overdue, true);
    assert.equal(result.unitConflict, true);
    assert.equal(result.shortage, 5);
  });

  it("leaves estimates unavailable for missing usage or balance and flags known zero stock", () => {
    assert.equal(projectCoverage({ ...product, dailyUse: null }, today).daysLeft, null);
    assert.equal(projectCoverage({ ...product, available: null }, today).outOfStock, false);
    assert.equal(projectCoverage({ ...product, available: 0, dailyUse: null }, today).attention, true);
  });
});

describe("stock recommendations", () => {
  it("counts usable supply arriving within lead time and keeps a dated shortage visible", () => {
    const planning = { ...product, available: 3, dailyUse: 2, supply: [
      delivery("2026-12-14", 2), delivery("2026-12-17", 20),
      { ...delivery("2026-12-13", 30), matchesUnit: false },
    ] };
    assert.deepEqual(recommendStock(planning, today, 3, 1),
      { minimum: 8, suggested: 3, incoming: 2, expectedBy: "2026-12-15" });
    assert.equal(projectCoverage(planning, today).shortage, 1.5);
  });

  it("waits for a usable balance and demand history", () => {
    assert.equal(recommendStock({ ...product, dailyUse: null }, today, 3, 1), null);
    assert.equal(recommendStock({ ...product, available: null }, today, 3, 1), null);
    assert.equal(recommendStock({ ...product, mixed: true }, today, 3, 1), null);
  });
});

describe("stock counting units", () => {
  it("displays compatible egg quantities from largest to smallest", () => {
    const eggs = { unit: "Pcs", units: [
      { code: "base", label: "Pcs", factor: 1, whole: true },
      { code: "tray", label: "Tray", factor: 30, whole: true },
      { code: "case", label: "Case", factor: 360, whole: true },
    ] };
    assert.deepEqual(productUnits(eggs).map(({ code }) => code), ["case", "tray", "base"]);
    assert.equal(formatStockQuantity(eggs, 512, "pieces"), "1 case · 5 trays · 2 pieces");
    assert.equal(formatStockQuantity(eggs, 5, "kilograms"), "5 kg");
  });
});

describe("stock viewer variant labels", () => {
  const variant = { unit: "Bottle", name: "Juice", section: "Juice", caption: null, pack_size: 1, pack_unit: "L" };

  it("distinguishes different packages with the same form and size", () => {
    assert.equal(stockVariantLabel({ ...variant, pack_format: "Bottle" }, true), "1 L · Bottle");
    assert.equal(stockVariantLabel({ ...variant, pack_format: "Pouch" }, true), "1 L · Pouch");
  });

  it("omits a generic pack label when the balance already says it", () => {
    const meat = { unit: "Box", name: "Belly", section: "Belly", caption: null, form: "Buo", pack_format: "Box" };
    assert.equal(stockVariantLabel(meat, true), "Buo");
    assert.equal(stockVariantLabel(meat, false), "Buo · Box");
  });
});

describe("shared form and size labels", () => {
  it("uses matching form and size headings and retains brand and packaging on picker variants", () => {
    const hamleg = { form: "Sliced #3", pack_size: 5, pack_unit: "kg", pack_format: "Box", brand: "Sadia", name: "Hamleg" };
    assert.equal(formSizeLabel(hamleg), "Sliced #3 · 5 kg");
    assert.equal(pickerCardLabel("form", "Hamleg", hamleg), formSizeLabel(hamleg));
    assert.equal(pickerVariantLabel("form", hamleg), "Sadia · Box");
    assert.notEqual(formSizeLabel({ ...hamleg, pack_size: 10 }), formSizeLabel(hamleg));
    assert.equal(formSizeLabel({ pack_format: "Loose" }), "Loose");
  });
});
