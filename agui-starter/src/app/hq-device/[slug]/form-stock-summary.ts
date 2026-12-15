import { formatUnitLabel } from "@/app/company/[slug]/operations/quantity-format";
import type { StationStockForecast, StationStockQuantity } from "@/lib/db.types";

export type FormStockIssue = "stock" | "units" | "separate" | "stale" | "history" | "no_usage";

type FormVariantStock = {
  unit: string;
  pack: string;
  outlook?: StationStockForecast["products"][string];
  balances: StationStockQuantity[];
};

const stockUnit = (unit: string) => formatUnitLabel(unit, 1).trim().toLowerCase();

export function summarizeFormStock(variants: FormVariantStock[], interchangeable: boolean) {
  const confirmed: number[] = [];
  const unknown: number[] = [];
  let incompatible = false;
  let total = 0;
  const signatures = new Set<string>();

  for (const [index, variant] of variants.entries()) {
    const { outlook, balances } = variant;
    const unit = stockUnit(variant.unit);
    if (outlook?.mixed || balances.some((balance) => stockUnit(balance.unit) !== unit)) {
      incompatible = true;
      continue;
    }
    const available = outlook?.available ?? (balances.length
      ? balances.reduce((sum, balance) => sum + balance.quantity, 0) : null);
    if (available == null) {
      unknown.push(index);
      continue;
    }
    signatures.add(JSON.stringify([unit, variant.pack]));
    confirmed.push(index);
    total += Math.max(0, available);
  }

  const mixed = incompatible || signatures.size > 1;
  const quantity = !mixed && confirmed.length ? total : null;
  const result = { confirmed, unknown, quantity };
  const pending = (reason: FormStockIssue) => ({ ...result, days: null, reason });
  const covered = (days: number) => ({ ...result, days, reason: null });
  if (mixed) return pending("units");
  if (unknown.length || quantity == null) return pending("stock");
  if (quantity === 0) return covered(0);

  if (variants.length === 1) {
    const outlook = variants[0].outlook;
    if (outlook?.days != null && outlook.days > 0) return covered(outlook.days);
    if (outlook?.coverageReason === "stale") return pending("stale");
    if (outlook?.coverageReason === "no_usage") return pending("no_usage");
    return pending("history");
  }

  if (!interchangeable) return pending("separate");
  const rates = variants.map(({ outlook }) => outlook?.dailyUse);
  if (rates.every((rate): rate is number => typeof rate === "number" && rate >= 0)) {
    const dailyUse = rates.reduce((sum, rate) => sum + rate, 0);
    return dailyUse > 0 ? covered(quantity / dailyUse) : pending("no_usage");
  }
  return pending(variants.some(({ outlook }) => outlook?.coverageReason === "stale") ? "stale" : "history");
}
