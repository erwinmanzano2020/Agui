import type { PlanningProduct, StockPlanning } from "@/lib/db.types";

const dayMs = 86_400_000;
const warningDays = 7;

export function addPlanningDays(date: string, days: number) {
  return new Date(Date.parse(date) + days * dayMs).toISOString().slice(0, 10);
}

function daysBetween(later: string, earlier: string) {
  return (Date.parse(later) - Date.parse(earlier)) / dayMs;
}

export function projectCoverage(product: PlanningProduct, today: string, basis?: {
  days: number | null; rate: number | null; supplyFactor: number | null; targetDays: number;
}) {
  const confirmed = product.supply.filter((entry) => entry.matchesUnit && entry.day >= today)
    .sort((a, b) => a.day.localeCompare(b.day));
  const next = confirmed[0] ?? null;
  const overdue = product.supply.some((entry) => entry.matchesUnit && entry.day < today);
  const unitConflict = product.supply.some((entry) => !entry.matchesUnit);
  const rate = basis ? basis.rate : product.dailyUse;
  const daysLeft = basis ? basis.days : product.available !== null && rate !== null && rate > 0 ? Math.max(0, product.available) / rate : null;
  let shortage: number | null = null;
  let coveredThrough: string | null = null;
  let includesSupply = false;

  if (daysLeft !== null && rate) {
    const horizon = Math.max(warningDays, basis?.targetDays ?? 0, next ? daysBetween(next.day, today) : 0);
    let coveredUntil = daysLeft;
    for (const supply of confirmed) {
      const arrival = daysBetween(supply.day, today);
      if (arrival > horizon) break;
      if (coveredUntil + 0.000001 < arrival) {
        shortage = coveredUntil;
        break;
      }
      // A scheduled variable box has no verified kg until it arrives.
      if (basis?.supplyFactor === null) continue;
      coveredUntil += supply.quantity * (basis?.supplyFactor ?? 1) / rate;
      includesSupply = true;
    }
    if (shortage === null && coveredUntil + 0.000001 < horizon) shortage = coveredUntil;
    if (shortage === null) coveredThrough = addPlanningDays(today, horizon);
  }
  const outOfStock = product.available !== null && product.available <= 0;
  return { daysLeft, next, overdue, unitConflict, shortage, outOfStock, coveredThrough, includesSupply,
    attention: outOfStock || shortage !== null || overdue || product.mixed || unitConflict };
}

// The branch's open batches have one row per allowed output.
export function countOpenBatches(batches: StockPlanning["batches"]) {
  return new Set(batches.map((batch) => batch.id)).size;
}

// Match the Needs Attention filter, assigning just one primary reason per item.
export function summarizeStockAttention(products: PlanningProduct[], today: string, calculate = projectCoverage) {
  const reasons = { "Out of stock": 0, "Shortage forecast": 0, "Overdue supply": 0, "Check units": 0 };
  let total = 0;
  for (const product of products) {
    const coverage = calculate(product, today);
    if (!coverage.attention) continue;
    total++;
    if (product.mixed || coverage.unitConflict) reasons["Check units"]++;
    else if (coverage.outOfStock) reasons["Out of stock"]++;
    else if (coverage.shortage !== null) reasons["Shortage forecast"]++;
    else if (coverage.overdue) reasons["Overdue supply"]++;
  }
  return { total, reasons };
}

export function recommendStock(product: PlanningProduct, today: string, leadDays: number, bufferDays: number) {
  if (product.mixed || product.available === null || !product.dailyUse || product.dailyUse < 0) return null;
  const rate = product.dailyUse;
  const expectedBy = addPlanningDays(today, leadDays);
  const incoming = product.supply.filter((entry) => entry.matchesUnit && entry.day >= today && entry.day <= expectedBy)
    .reduce((total, entry) => total + entry.quantity, 0);
  const minimum = rate * (leadDays + bufferDays);
  const suggested = Math.max(0, minimum - Math.max(0, product.available) - incoming);
  return { minimum, suggested, incoming, expectedBy };
}
