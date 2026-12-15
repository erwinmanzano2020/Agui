import { notFound } from "next/navigation";
import { requireAuth } from "@/lib/auth/require-auth";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import type { CatalogGroup, PickerSettings } from "../../../../types";
import { ProductForm } from "../../new/product-form";
import { catalogOptions } from "../../catalog-options";

export const dynamic = "force-dynamic";

export default async function EditProduct({ params }: { params: Promise<{ slug: string; product: string }> }) {
  const { slug, product: productId } = await params;
  const inventory = `/company/${slug}/operations/inventory`;
  const { supabase } = await requireAuth(`${inventory}/products/${productId}/edit`);
  const house = await loadBusinessBySlug(slug);
  if (!house) notFound();

  const [catalog, groupList, choices] = await Promise.all([
    supabase.rpc("operations_get_picker_settings", { p_house: house.id }),
    supabase.rpc("operations_get_catalog_groups", { p_house: house.id }),
    supabase.rpc("operations_catalog_choices", { p_house: house.id }),
  ]);
  if (catalog.error?.code === "42501" || groupList.error?.code === "42501") notFound();
  if (catalog.error || groupList.error || choices.error || !catalog.data || !groupList.data || !choices.data) throw new Error("Could not open product setup.");
  const product = (catalog.data as PickerSettings[]).find((item) => item.id === productId);
  if (!product) notFound();
  if (!product.edit_version) throw new Error("Could not load the current product version.");
  const [templateChoices, summaries] = await Promise.all([
    supabase.rpc("operations_product_template_choices", { p_house: house.id, p_product: productId }),
    supabase.rpc("operations_planning_groups", { p_house: house.id }),
  ]);
  if (templateChoices.error || !templateChoices.data) throw new Error("Could not load processing templates.");
  const groups = groupList.data as CatalogGroup[];

  return <main className="mx-auto max-w-5xl space-y-5 py-6 font-sans">
    <header className="space-y-1">
      <p className="text-sm">{house.brand_name || house.name} · Inventory</p>
      <h1 className="text-2xl font-semibold">Edit product</h1>
      <p>{product.name}</p>
    </header>
    <ProductForm slug={slug} productId={productId} inventory={inventory} groups={groups} templates={templateChoices.data.templates} supplyMethod={templateChoices.data.source} stockSummaries={summaries.data ?? []}
      initialGroup={groups.find((item) => item.id === product.group_id)} product={product}
      options={catalogOptions(choices.data, groups, catalog.data)} />
  </main>;
}
