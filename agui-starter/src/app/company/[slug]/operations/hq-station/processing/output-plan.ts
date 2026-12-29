import type { WorkEvent } from "@/lib/operations-processing.types";
import { formatStockQuantity, productUnits, type StockLine } from "../../quantity-format";

export type OutputMode = "additional" | "total" | null;

// Work events contain stock units. The write contract always takes a positive increment.
export function planOutput(events: WorkEvent[], lines: StockLine[], mode: OutputMode) {
  const previous = new Map<string, number>();
  for (const event of events) for (const line of event.lines) {
    if (line.kind !== "ready") continue;
    const key = line.product + "/" + line.unit;
    previous.set(key, (previous.get(key) ?? 0) + Math.round(line.quantity * 1000));
  }
  const additions: StockLine[] = [];
  const summary: string[] = [];
  const invalid = (error: string) => ({ error, additions: [], summary: [] });
  for (const row of lines) {
    const { product, entries } = row;
    if (!Object.values(entries).some((v) => v.trim())) continue;
    const prior = previous.get(product.id + "/" + product.unit) ?? 0;
    if (previous.size && !mode) return invalid("Choose extra output or total so far.");
    const units = productUnits(product);
    let entered = 0;
    for (const u of units) {
      const v = entries[u.code]?.trim();
      if (!v) continue;
      if (!/^\d{1,7}(?:\.\d{1,3})?$/.test(v) || (u.whole && !Number.isInteger(Number(v))) || (!u.factor && u.label !== product.unit))
        return invalid("Check the quantity or unit for " + product.name + ".");
      entered += Number(v) * (u.factor ?? 1) * 1000;
    }
    if (!entered || Math.abs(entered - Math.round(entered)) > 0.00001)
      return invalid("Check the precision and quantity for " + product.name + ".");
    const delta = Math.round(entered) - (mode === "total" ? prior : 0);
    if (delta < 0) return invalid("Total is below the amount already posted. Check the tally or ask a manager to review the batch.");
    if (delta && prior && mode === "total") {
      const base = units.find((u) => (u.factor ?? 1) === 1 && u.label === product.unit);
      if (!base || (base.whole && delta % 1000) || delta >= 1e10)
        return invalid("This difference cannot be recorded in stock units. Enter extra output instead.");
      additions.push({ product, entries: { [base.code]: String(delta / 1000) } });
    } else if (delta) additions.push(row);
    const fmt = (v: number) => v ? formatStockQuantity(product, v / 1000, product.unit) : "0";
    summary.push(product.name + " · Posted " + fmt(prior) + " + adding " + fmt(delta) + " = " + fmt(prior + delta));
  }
  return { error: "", additions, summary };
}
