import assert from "node:assert/strict";
import test from "node:test";
import { summarizeFormStock } from "@/app/hq-device/[slug]/form-stock-summary";

function box(available: number | null, dailyUse: number | null, days: number | null = null) {
  return { unit: "Box", pack: "box", balances: [], outlook: {
    available, dailyUse, days, attention: null, next: null,
  } };
}

test("a single form variant displays stock and its own coverage", () => {
  assert.deepEqual(summarizeFormStock([box(28, 7, 4)], false), {
    confirmed: [0], unknown: [], quantity: 28, days: 4, reason: null,
  });
});

test("a missing variant keeps the known quantity and blocks a combined estimate", () => {
  assert.deepEqual(summarizeFormStock([box(28, 7), box(null, null), box(0, null)], true), {
    confirmed: [0, 2], unknown: [1], quantity: 28, days: null, reason: "stock",
  });
});

test("interchangeable stock divides the total by actual combined use, including use by an empty variant", () => {
  const variants = [box(28, 7), box(0, 7)];
  assert.equal(summarizeFormStock(variants, true).days, 2);
  assert.equal(summarizeFormStock(variants, false).reason, "separate");
  assert.equal(summarizeFormStock([box(28, 7), box(0, null)], true).reason, "history");
  assert.equal(summarizeFormStock([box(0, null), box(0, null)], true).days, 0);
});

test("cases, pieces and different packs cannot be pooled", () => {
  for (const other of [{ ...box(2, 1), unit: "Piece" }, { ...box(2, 1), pack: "20 kg" }]) {
    const result = summarizeFormStock([box(28, 7), other], true);
    assert.equal(result.quantity, null);
    assert.equal(result.days, null);
    assert.equal(result.reason, "units");
  }
});
