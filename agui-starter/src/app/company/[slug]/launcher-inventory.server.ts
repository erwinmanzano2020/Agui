import "server-only";

import { loadAttentionRules } from "./operations/stock-planning/attention.server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { planningAlertCounts, type LauncherAlert } from "./launcher-alerts";

export async function loadLauncherInventory(houseId: string, root: string) {
  const supabase = await createServerSupabaseClient();
  const workspace = await supabase.rpc("operations_physical_count_workspace", { p_house: houseId });
  if (workspace.error || !workspace.data?.canManage) {
    return { canManage: false, alerts: [], unavailable: Boolean(workspace.error && workspace.error.code !== "42501") };
  }

  const rules = loadAttentionRules(supabase, houseId);
  const result = await Promise.all(workspace.data.branches.map(async (branch) => {
    const scope = { p_house: houseId, p_branch: branch.id };
    const [counts, planning, calculate] = await Promise.all([
      supabase.rpc("operations_physical_count_workspace", scope),
      supabase.rpc("operations_stock_planning", scope),
      rules.then((load) => load?.(branch.id)),
    ]);
    const alerts: LauncherAlert[] = [];
    const pendingCounts = counts.data?.canManage ? counts.data.pending.length : 0;
    if (pendingCounts > 0) alerts.push({
      app: "counts", level: "pending", count: pendingCounts, branch: branch.name,
      href: `${root}/physical-count?branch=${branch.id}#pending-review`,
      label: pendingCounts === 1 ? "physical count for review" : "physical counts for review",
    });

    if (planning.data && calculate) {
      const { urgent, pending } = planningAlertCounts(planning.data, calculate);
      const href = `${root}/stock-planning?branch=${branch.id}&filter=attention`;
      if (urgent > 0) alerts.push({
        app: "planning", level: "urgent", count: urgent, branch: branch.name, href,
        label: urgent === 1 ? "product out of stock or short within a day" : "products out of stock or short within a day",
      });
      if (pending > 0) alerts.push({
        app: "planning", level: "pending", count: pending, branch: branch.name, href,
        label: pending === 1 ? "product to check in Planning" : "products to check in Planning",
      });
    }
    return { alerts, unavailable: Boolean(counts.error || planning.error || !calculate) };
  }));

  return {
    canManage: true,
    alerts: result.flatMap(({ alerts }) => alerts).sort((a, b) => Number(b.level === "urgent") - Number(a.level === "urgent")),
    unavailable: result.some(({ unavailable }) => unavailable),
  };
}
