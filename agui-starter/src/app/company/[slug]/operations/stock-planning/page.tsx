import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAuth } from "@/lib/auth/require-auth";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import type { PickerData } from "../types";
import { PlanningBoard } from "./planning-board";

export const dynamic = "force-dynamic";

export default async function StockPlanningPage({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ branch?: string; item?: string; receipt?: string; group?: string }>;
}) {
  const { slug } = await params;
  const filters = await searchParams;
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
  if (!selected) return <main className="p-5"><h1>Planning &amp; Intelligence</h1><p>Add a branch to view stock coverage.</p></main>;
  const receipt = filters.receipt && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(filters.receipt) ? filters.receipt : null;
  const args = { p_house: house.id, p_branch: selected.id };
  const [result, receiptMatches, groupSettings, processing] = await Promise.all([
    supabase.rpc("operations_stock_planning", args),
    receipt ? supabase.rpc("operations_planning_receipt_products", { ...args, p_delivery: receipt }) : null,
    supabase.rpc("operations_planning_groups", { p_house: house.id }),
    receipt ? null : supabase.rpc("operations_get_processing_work", { p_house: house.id }),
  ]);
  if (result.error?.code === "42501") notFound();
  if (result.error || !result.data || receiptMatches?.error) throw new Error("Could not load stock planning.");

  const receiptProducts: string[] = receiptMatches?.data ?? [];
  const initialItem = filters.item ?? (receiptProducts.length === 1 ? receiptProducts[0] : undefined);

  return <main className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6">
    <header className="space-y-2">
      <Link className="inline-flex min-h-11 items-center font-semibold underline" href={`${root}/hq-station`}>Inventory Control Center</Link>
      <h1 className="text-3xl font-semibold sm:text-4xl">Planning &amp; Intelligence</h1>
    </header>
    <nav aria-label="Planning branch" className="flex flex-wrap gap-2">
      {branches.map((branch) => <Link key={branch.id} href={`${root}/stock-planning?branch=${branch.id}`}
        className="inline-flex min-h-11 items-center rounded-lg border border-border px-4 font-semibold aria-[current=page]:bg-[var(--hq-soft)]"
        aria-current={branch.id === selected.id ? "page" : undefined}>{branch.name}</Link>)}
    </nav>
    <PlanningBoard key={`${selected.id}:${receipt ?? ""}`} slug={slug} data={result.data} initialItem={initialItem}
      templates={processing?.data?.templates ?? []} groups={groupSettings.data ?? []} initialGroup={filters.group} catalog={picker.data.products} receipt={receipt} receiptProducts={receiptProducts} requestId={crypto.randomUUID()} />
  </main>;
}
