import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAuth } from "@/lib/auth/require-auth";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import { catalogOptions } from "../catalog-options";
import type { Database } from "@/lib/db.types";
import type { PickerSettings } from "../../../types";
import { ProductGrid } from "./product-grid";

export const dynamic = "force-dynamic";

export default async function BulkProducts({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const root = "/company/" + slug + "/operations/inventory/products";
  const { supabase } = await requireAuth(root + "/bulk");
  const house = await loadBusinessBySlug(slug);
  if (!house) notFound();
  const scope = { p_house: house.id };
  const [saved, groups, products, lifecycle] = await Promise.all([
    supabase.rpc("operations_catalog_choices", scope),
    supabase.rpc("operations_get_catalog_groups", scope),
    supabase.rpc("operations_get_picker_settings", scope),
    supabase.rpc("operations_product_lifecycle", scope),
  ]);
  if ([saved, groups, products, lifecycle].some((response) => response.error?.code === "42501")) notFound();
  if (!saved.data || !groups.data || !products.data || !lifecycle.data) throw new Error("Could not load product setup.");
  const lifecycleRows: Database["public"]["Functions"]["operations_product_lifecycle"]["Returns"] = lifecycle.data;
  const active = new Set(lifecycleRows.filter((item) => !item.archived).map((item) => item.id));
  const rows = (products.data as PickerSettings[]).filter((product) => active.has(product.id) && product.edit_version);
  return <main className="space-y-4 py-6">
    <nav className="flex flex-wrap gap-4" aria-label="Product management">
      <Link href={root} className="inline-flex min-h-10 items-center underline">Manage products</Link>
      <Link href={root + "/options"} target="_blank" rel="noopener" className="inline-flex min-h-10 items-center underline">Product options</Link>
    </nav>
    <h1 className="text-2xl font-semibold">Bulk edit products</h1>
    <p className="text-sm text-muted-foreground">Edit the table, then review and save the changed rows together. Stock units are fixed on existing products.</p>
    <ProductGrid slug={slug} products={rows} groups={groups.data} options={catalogOptions(saved.data, groups.data, rows)} />
  </main>;
}
