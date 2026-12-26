import type { StockPlanning } from "@/lib/db.types";
import { projectCoverage } from "./operations/stock-planning/forecast";

export type LauncherAlert = {
  app: "planning" | "counts";
  level: "urgent" | "pending";
  count: number;
  branch: string;
  href: string;
  label: string;
};

export function planningAlertCounts(data: Pick<StockPlanning, "today" | "products">) {
  let urgent = 0;
  let pending = 0;
  for (const item of data.products) {
    const coverage = projectCoverage(item, data.today);
    if (!item.mixed && coverage.shortage !== null && coverage.shortage < 1) urgent++;
    else if (coverage.shortage !== null || coverage.overdue || item.mixed || coverage.unitConflict) pending++;
  }
  return { urgent, pending };
}

export function badgeSummary(alerts: LauncherAlert[]) {
  let urgent = 0;
  let pending = 0;
  for (const alert of alerts) {
    if (alert.level === "urgent") urgent += alert.count;
    else pending += alert.count;
  }
  return {
    total: urgent + pending,
    level: urgent > 0 ? "urgent" : "pending",
    label: [urgent > 0 && `${urgent} urgent`, pending > 0 && `${pending} pending`].filter(Boolean).join(", "),
  } as const;
}
