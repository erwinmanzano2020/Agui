import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAuth } from "@/lib/auth/require-auth";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import type { PickerData } from "../types";
import { PlanningBoard } from "./planning-board";
import { InventoryToolbar, InventoryWorkspace } from "../inventory-workspace";
import styles from "../inventory-workspace.module.css";

export const dynamic = "force-dynamic";

export default async function StockPlanningPage({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ branch?: string; item?: string; receipt?: string; group?: string; settings?: string; filter?: string }>;
}) {
  const { slug } = await params;
  const filters = await searchParams;
  const settings = filters.settings === "forecast";
  const initialFilter = filters.filter === "attention" && !settings && !filters.receipt ? "attention" : "all";
  const root = `/company/${slug}/operations`;
  const { supabase } = await requireAuth(`${root}/stock-planning`);
  const house = await loadBusinessBySlug(slug);
  if (!house) notFound();
  const picker = await supabase.rpc("operations_get_picker", { p_house: house.id });
  if (picker.error?.code === "42501") notFound();
  if (picker.error || !picker.data) throw new Error("Could not load planning branches.");
  if (!picker.data.can_manage) notFound();
  const branches: PickerData["branches"] = picker.data.branches;
  const selected = branches.find((branch) => branch.id === filters.branch)
    ?? branches.find((branch) => branch.name.trim().toLowerCase() === "hq") ?? branches[0];
  if (!selected) return <InventoryWorkspace slug={slug}>
    <InventoryToolbar title="Stock & Planning" /><p className={styles.content}>Add a branch to view stock coverage.</p>
  </InventoryWorkspace>;
  const receipt = filters.receipt && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(filters.receipt) ? filters.receipt : null;
  const args = { p_house: house.id, p_branch: selected.id };
  const [result, receiptMatches, groupSettings, processing, layout, weights, lead] = await Promise.all([
    supabase.rpc("operations_stock_planning", args),
    receipt ? supabase.rpc("operations_planning_receipt_products", { ...args, p_delivery: receipt }) : null,
    supabase.rpc("operations_planning_groups", { p_house: house.id }),
    receipt ? null : supabase.rpc("operations_get_processing_work", { p_house: house.id }),
    supabase.rpc("operations_get_picker_layout", { p_house: house.id }),
    supabase.rpc("operations_planning_weights", args),
    supabase.rpc("operations_product_planning_lead", { p_house: house.id }),
  ]);
  if (result.error?.code === "42501") notFound();
  if (result.error || !result.data || receiptMatches?.error || groupSettings.error || lead.error) throw new Error("Could not load stock planning.");

  const receiptProducts: string[] = receiptMatches?.data ?? [];
  const initialItem = filters.item ?? (receiptProducts.length === 1 ? receiptProducts[0] : undefined);

  return <InventoryWorkspace slug={slug} settings={settings}>
    <InventoryToolbar title="Stock & Planning">
    <nav aria-label="Planning branch" className="flex flex-wrap gap-2">
      {branches.map((branch) => <Link key={branch.id} href={`${root}/stock-planning?branch=${branch.id}${settings ? "&settings=forecast#forecast-source" : ""}`}
        className="inline-flex min-h-11 items-center rounded-lg border border-border px-4 font-semibold aria-[current=page]:bg-[var(--hq-soft)]"
        aria-current={branch.id === selected.id ? "page" : undefined}>{branch.name}</Link>)}
    </nav>
    </InventoryToolbar>
    <div className={styles.content}>
    {weights.error && <p role="status">Verified weight totals are unavailable.</p>}
    <PlanningBoard key={`${selected.id}:${receipt ?? ""}:${settings}:${initialFilter}`} initialFilter={initialFilter} slug={slug} data={result.data} initialItem={initialItem} showSettings={settings}
      layout={layout.data ?? undefined} lead={lead.data ?? {}} weights={weights.data ?? {}} templates={processing?.data?.templates ?? []} groups={groupSettings.data ?? []} initialGroup={filters.group} catalog={picker.data.products} receipt={receipt} receiptProducts={receiptProducts} requestId={crypto.randomUUID()} />
    </div>
  </InventoryWorkspace>;
}
