import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import { requireAuth } from "@/lib/auth/require-auth";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import { ProductForm } from "./product-form";
import { catalogOptions } from "../catalog-options";
import { stationControl, stationSecondary } from "../../../station-controls";
import type { Database } from "@/lib/db.types";
import type { CatalogGroup, PickerSettings } from "../../../types";
import { catalogPreviewProduct } from "../catalog-preview-product";
import { emptyPickerLayout } from "@/lib/operations-picker-layout.types";

export const dynamic = "force-dynamic";

export default async function AddProduct({ params, searchParams }: {
  params: Promise<{ slug: string }>; searchParams: Promise<{ group?: string; copy?: string; focus?: string }>;
}) {
  const { slug } = await params;
  const { group, copy, focus } = await searchParams;
  const inventory = `/company/${slug}/operations/inventory`;
  const { supabase } = await requireAuth(`${inventory}/products/new`);
  const house = await loadBusinessBySlug(slug);
  if (!house) notFound();

  const scope = { p_house: house.id };
  const [groupList, catalog, lifecycle, choices, templateChoices, summaries, layout] = await Promise.all([
    supabase.rpc("operations_get_catalog_groups", scope),
    supabase.rpc("operations_get_picker_settings", scope),
    supabase.rpc("operations_product_lifecycle", scope),
    supabase.rpc("operations_catalog_choices", scope),
    supabase.rpc("operations_product_template_choices", { ...scope, p_product: null }),
    supabase.rpc("operations_planning_groups", scope),
    supabase.rpc("operations_get_picker_layout", scope),
  ]);
  if ([groupList, catalog, lifecycle, choices].some((item) => item.error?.code === "42501")) notFound();
  if (!groupList.data || !catalog.data || !lifecycle.data || !choices.data || !templateChoices.data) {
    throw new Error("Could not open product setup.");
  }
  const groups = groupList.data as CatalogGroup[];
  const lifecycleRows: Database["public"]["Functions"]["operations_product_lifecycle"]["Returns"] = lifecycle.data;
  const activeIds = new Set(lifecycleRows.filter((item) => !item.archived).map((item) => item.id));
  const active = (catalog.data as PickerSettings[]).filter((item) => activeIds.has(item.id));
  const duplicate = active.find((item) => item.id === copy);
  if (copy && !duplicate) notFound();
  const [originalSetup, weights] = duplicate ? await Promise.all([
    supabase.rpc("operations_product_template_choices", { ...scope, p_product: duplicate.id }),
    supabase.rpc("operations_box_weight_catalog", scope),
  ]) : [null, null];
  if (originalSetup?.error) throw new Error("Could not load the source product settings.");

  return (
    <main className="mx-auto max-w-6xl space-y-5 py-6 font-sans">
      <header className="space-y-1">
        <p className="text-sm">{house.brand_name || house.name} · Inventory</p>
        <h1 className="text-2xl font-semibold">Add product</h1>
      </header>
      <form className="flex flex-wrap items-end gap-3 rounded-xl border border-border p-4"
        action={inventory + "/products/new"}>
        <label className="min-w-44 flex-1 text-sm font-medium">Copy setup from a product
          <select className={stationControl} name="copy" defaultValue={duplicate?.id ?? ""}>
            <option value="">Choose an existing product</option>
            {active.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
          </select>
        </label>
        <button className={stationSecondary}>Copy product setup</button>
      </form>
      <ProductForm key={duplicate?.id ?? group ?? ""} slug={slug} productId={randomUUID()} inventory={inventory} groups={groups}
        templates={templateChoices.data.templates} supplyMethod={originalSetup?.data?.source ?? templateChoices.data.source}
        stockSummaries={summaries.data ?? []} initialGroup={groups.find((item) => item.id === (duplicate?.group_id ?? group))}
        duplicate={duplicate} boxWeight={duplicate ? weights?.data?.[duplicate.id] : undefined} catalog={active.map(catalogPreviewProduct)} layout={layout.data ?? emptyPickerLayout} focusVariant={focus === "variant"}
        options={catalogOptions(choices.data, groups, active)} />
    </main>
  );
}
