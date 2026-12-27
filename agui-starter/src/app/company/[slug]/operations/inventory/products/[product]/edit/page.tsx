import { notFound } from "next/navigation";
import { requireAuth } from "@/lib/auth/require-auth";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import type { CatalogGroup, PickerSettings } from "../../../../types";
import { ProductForm } from "../../new/product-form";
import { catalogOptions } from "../../catalog-options";
import { catalogPreviewProduct } from "../../catalog-preview-product";
import { emptyPickerLayout } from "@/lib/operations-picker-layout.types";

export const dynamic = "force-dynamic";

export default async function EditProduct({ params }: { params: Promise<{ slug: string; product: string }> }) {
  const { slug, product: productId } = await params;
  const inventory = `/company/${slug}/operations/inventory`;
  const { supabase } = await requireAuth(`${inventory}/products/${productId}/edit`);
  const house = await loadBusinessBySlug(slug);
  if (!house) notFound();

  const [catalog, groupList, choices, layout, lifecycle, weights] = await Promise.all([
    supabase.rpc("operations_get_picker_settings", { p_house: house.id }),
    supabase.rpc("operations_get_catalog_groups", { p_house: house.id }),
    supabase.rpc("operations_catalog_choices", { p_house: house.id }),
    supabase.rpc("operations_get_picker_layout", { p_house: house.id }),
    supabase.rpc("operations_product_lifecycle", { p_house: house.id }),
    supabase.rpc("operations_box_weight_catalog", { p_house: house.id }),
  ]);
  if (catalog.error?.code === "42501" || groupList.error?.code === "42501") notFound();
  if (catalog.error || groupList.error || choices.error || !catalog.data || !groupList.data || !choices.data) throw new Error("Could not open product setup.");
  if (weights.error) throw new Error("Could not load box weight settings.");
  const products = catalog.data as PickerSettings[];
  const product = products.find((item) => item.id === productId);
  if (!product) notFound();
  if (!product.edit_version) throw new Error("Could not load the current product version.");
  const [templateChoices, summaries, lead] = await Promise.all([
    supabase.rpc("operations_product_template_choices", { p_house: house.id, p_product: productId }),
    supabase.rpc("operations_planning_groups", { p_house: house.id }),
    supabase.rpc("operations_product_planning_lead", { p_house: house.id }),
  ]);
  if (templateChoices.error || !templateChoices.data || lead.error || summaries.error) throw new Error("Could not load processing templates.");
  const groups = groupList.data as CatalogGroup[];

  const archived = new Set((lifecycle.data ?? []).filter((item: { archived: boolean }) => item.archived).map((item: { id: string }) => item.id));
  return <main className="mx-auto max-w-6xl space-y-5 py-6 font-sans">
    <header className="space-y-1">
      <p className="text-sm">{house.brand_name || house.name} · Inventory</p>
      <h1 className="text-2xl font-semibold">Edit product</h1>
      <p>{product.name}</p>
    </header>
    <ProductForm slug={slug} productId={productId} inventory={inventory} groups={groups} templates={templateChoices.data.templates} supplyMethod={templateChoices.data.source} stockSummaries={summaries.data ?? []}
      initialGroup={groups.find((item) => item.id === product.group_id)} product={product} leadDays={lead.data?.[productId]} boxWeight={weights.data?.[productId]}
      catalog={products.filter((item) => !archived.has(item.id)).map(catalogPreviewProduct)} layout={layout.data ?? emptyPickerLayout}
      options={catalogOptions(choices.data, groups, products)} />
  </main>;
}
