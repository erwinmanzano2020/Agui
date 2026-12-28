import { movementPeriods } from "../inventory/movement-periods";
import { parseKind, stockBranch, type Report, type Kind } from "./stock-report";
import { notFound } from "next/navigation";
import { requireAuth } from "@/lib/auth/require-auth";
import { loadBusinessBySlug } from "@/lib/workspaces/server";

import { PlanningBoard } from "./planning-board";
import { InventoryToolbar, InventoryWorkspace, inventoryWorkspaceData } from "../inventory-workspace";
import styles from "../inventory-workspace.module.css";

export const dynamic = "force-dynamic";

export default async function StockPlanningPage({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ branch?: string; item?: string; receipt?: string; group?: string; settings?: string; filter?: string; kind?: string; from?: string; to?: string; compareFrom?: string; compareTo?: string }>;
}) {
  const { slug } = await params;
  const filters = await searchParams;
  const settings = filters.settings === "forecast";
  const root = `/company/${slug}/operations`;
  const { supabase } = await requireAuth(`${root}/stock-planning`);
  const house = await loadBusinessBySlug(slug);
  if (!house) notFound();
  const picker = await supabase.rpc("operations_get_picker", { p_house: house.id });
  if (picker.error?.code === "42501") notFound();
  if (picker.error || !picker.data) throw new Error("Could not load planning branches.");
  if (!picker.data.can_manage) notFound();
  const { scope } = await inventoryWorkspaceData(slug);
  if (!scope.canManage) notFound();
  const selected = stockBranch(scope.branches, picker.data.branches, filters.branch);
  if (filters.branch && !selected) notFound();
  if (!selected) return <InventoryWorkspace slug={slug}>
    <InventoryToolbar title="Stock & Planning" /><p className={styles.content}>Add a branch to view stock coverage.</p>
  </InventoryWorkspace>;
  const receipt = filters.receipt && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(filters.receipt) ? filters.receipt : null;
  const args = { p_house: house.id, p_branch: selected.id };
  const { windows, error } = movementPeriods(new Date(), filters);
  const kind = parseKind(filters.kind);
  const kinds = [...new Set<Kind>(["send", "receive", kind])];
  const reports = receipt || settings ? [] : kinds.map(async p_kind => {
    const p_windows = windows.filter(w => Date.parse(w.start) < Date.parse(w.end))
      .map(w => ({ start_at: w.start, end_at: w.end }));
    const response = await supabase.rpc("operations_movement_report", { ...args, p_kind, p_windows });
    if (response.error?.code === "42501") notFound();
    return [p_kind, response.error ? undefined : response.data] as const;
  });
  const [result, receiptMatches, groupSettings, processing, layout, weights, lead, movementData, counts] = await Promise.all([
    supabase.rpc("operations_stock_planning", args),
    receipt ? supabase.rpc("operations_planning_receipt_products", { ...args, p_delivery: receipt }) : null,
    supabase.rpc("operations_planning_groups", { p_house: house.id }),
    receipt ? null : supabase.rpc("operations_get_processing_work", { p_house: house.id }),
    supabase.rpc("operations_get_picker_layout", { p_house: house.id }),
    supabase.rpc("operations_planning_weights", args),
    supabase.rpc("operations_product_planning_lead", { p_house: house.id }),
    Promise.all(reports),
    supabase.rpc("operations_physical_count_workspace", args),
  ]);
  if (result.error?.code === "42501") notFound();
  if (result.error || !result.data || receiptMatches?.error || groupSettings.error || lead.error) throw new Error("Could not load stock planning.");

  const receiptProducts: string[] = receiptMatches?.data ?? [];
  const initialItem = filters.item ?? (receiptProducts.length === 1 ? receiptProducts[0] : undefined);

  const report: Report = { kind, windows, error, records: Object.fromEntries(movementData) };
  return <InventoryWorkspace slug={slug} pending={counts.data?.pending.length}>
    {(receipt || settings) && <InventoryToolbar title={settings ? "Forecast settings" : "Match receipt"} />}
    {weights.error && <p role="status">Verified weight totals are unavailable.</p>}
    <PlanningBoard key={`${selected.id}:${receipt ?? ""}:${settings}`} report={report} slug={slug} data={result.data} initialItem={initialItem} showSettings={settings}
      layout={layout.data ?? undefined} lead={lead.data ?? {}} weights={weights.data ?? {}} templates={processing?.data?.templates ?? []} groups={groupSettings.data ?? []} initialGroup={filters.group} catalog={picker.data.products} receipt={receipt} receiptProducts={receiptProducts} requestId={crypto.randomUUID()} />
  </InventoryWorkspace>;
}
