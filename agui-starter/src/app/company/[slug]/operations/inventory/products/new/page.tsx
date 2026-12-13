import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import { requireAuth } from "@/lib/auth/require-auth";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import { ProductForm } from "./product-form";
import type { CatalogGroup } from "../../../types";

export const dynamic = "force-dynamic";

export default async function AddProduct({ params, searchParams }: {
  params: Promise<{ slug: string }>; searchParams: Promise<{ group?: string }>;
}) {
  const { slug } = await params;
  const { group } = await searchParams;
  const inventory = `/company/${slug}/operations/inventory`;
  const { supabase } = await requireAuth(`${inventory}/products/new`);
  const house = await loadBusinessBySlug(slug);
  if (!house) notFound();

  const { data, error } = await supabase.rpc("operations_get_catalog_groups", { p_house: house.id });
  if (error?.code === "42501") notFound();
  if (error || !data) throw new Error("Could not open product setup.");
  const [templateChoices, summaries] = await Promise.all([
    supabase.rpc("operations_product_template_choices", { p_house: house.id, p_product: null }),
    supabase.rpc("operations_planning_groups", { p_house: house.id }),
  ]);
  if (templateChoices.error || !templateChoices.data) throw new Error("Could not load processing templates.");
  const groups = data as CatalogGroup[];

  return (
    <main className="mx-auto max-w-5xl space-y-5 py-6 font-sans">
      <header className="space-y-1">
        <p className="text-sm">{house.brand_name || house.name} · Inventory</p>
        <h1 className="text-2xl font-semibold">Add product</h1>
      </header>
      <ProductForm slug={slug} productId={randomUUID()} inventory={inventory} groups={groups} templates={templateChoices.data.templates} supplyMethod={templateChoices.data.source} stockSummaries={summaries.data ?? []} initialGroup={groups.find((item) => item.id === group)} />
    </main>
  );
}
