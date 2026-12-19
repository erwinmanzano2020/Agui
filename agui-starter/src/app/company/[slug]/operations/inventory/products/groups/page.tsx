import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAuth } from "@/lib/auth/require-auth";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import { emptyPickerLayout } from "@/lib/operations-picker-layout.types";
import { stationSecondary } from "../../../station-controls";
import type { CatalogGroup, PickerSettings } from "../../../types";
import { catalogOptions } from "../catalog-options";
import { catalogPreviewProduct } from "../catalog-preview-product";
import { CatalogGroupForm } from "./group-form";

export const dynamic = "force-dynamic";

export default async function ManageProductGroups({ params, searchParams }: {
  params: Promise<{ slug: string }>; searchParams: Promise<{ group?: string; saved?: string }>;
}) {
  const { slug } = await params;
  const { group, saved } = await searchParams;
  const root = "/company/" + slug + "/operations/inventory/products";
  const { supabase } = await requireAuth(root + "/groups");
  const house = await loadBusinessBySlug(slug);
  if (!house) notFound();
  const scope = { p_house: house.id };
  const [groupResult, choices, catalogResult, lifecycle, layout] = await Promise.all([
    supabase.rpc("operations_get_catalog_groups", scope), supabase.rpc("operations_catalog_choices", scope),
    supabase.rpc("operations_get_picker_settings", scope), supabase.rpc("operations_product_lifecycle", scope),
    supabase.rpc("operations_get_picker_layout", scope),
  ]);
  if (groupResult.error?.code === "42501") notFound();
  if (!groupResult.data || !choices.data || !catalogResult.data || !lifecycle.data || layout.error) {
    throw new Error("Could not load product groups.");
  }
  const groups = groupResult.data as CatalogGroup[];
  const selected = groups.find((item) => item.id === group);
  if (group && !selected) notFound();
  const catalog = catalogResult.data as PickerSettings[];
  const active = new Set((lifecycle.data as { id: string; archived: boolean }[]).filter((item) => !item.archived).map((item) => item.id));
  const counts = new Map<string, number>();
  for (const item of catalog) if (item.group_id) counts.set(item.group_id, 1 + (counts.get(item.group_id) ?? 0));

  return <main className="mx-auto max-w-6xl space-y-4 py-6">
    <Link href={root} className="inline-flex min-h-10 items-center underline">Manage products</Link>
    <h1 className="text-2xl font-semibold">Manage Product Groups</h1>
    {saved && <p role="status">Product group saved.</p>}
    <div className="grid items-start gap-4 md:grid-cols-[minmax(15rem,0.55fr)_minmax(0,1fr)]">
      <nav aria-label="Product groups" className="space-y-3 rounded-xl border border-border p-4">
        <Link href={root + "/groups"} className={stationSecondary + " inline-flex items-center"}>Add product group</Link>
        <ul className="max-h-[60vh] divide-y divide-border overflow-auto">
          {groups.map((item) => <li key={item.id}><Link className="block min-h-11 rounded-md px-2 py-2 aria-[current=page]:bg-muted"
            href={root + "/groups?group=" + item.id} aria-current={group === item.id ? "page" : undefined}>
            <strong>{item.name}</strong><span className="block text-sm">{[item.department, item.category, (counts.get(item.id) ?? 0) + " products", item.archived && "Archived"].filter(Boolean).join(" · ")}</span>
          </Link></li>)}
        </ul>
      </nav>
      <CatalogGroupForm key={selected ? selected.id + ":" + selected.version : "new"} slug={slug} root={root}
        group={selected} options={catalogOptions(choices.data, groups, catalog)}
        layout={layout.data ?? emptyPickerLayout}
        products={catalog.filter((item) => item.group_id === group && active.has(item.id)).map(catalogPreviewProduct)} />
    </div>
  </main>;
}
