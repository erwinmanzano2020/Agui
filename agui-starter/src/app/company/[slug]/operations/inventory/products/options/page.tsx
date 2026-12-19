import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAuth } from "@/lib/auth/require-auth";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import { catalogOptions } from "../catalog-options";
import { OptionManager } from "./option-manager";
import type { CatalogChoice } from "@/lib/db.types";
import type { CatalogGroup, PickerSettings } from "../../../types";

export const dynamic = "force-dynamic";

export default async function ProductOptions({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const root = "/company/" + slug + "/operations/inventory/products";
  const { supabase } = await requireAuth(root + "/options");
  const house = await loadBusinessBySlug(slug);
  if (!house) notFound();
  const [saved, groups, products] = await Promise.all([
    supabase.rpc("operations_catalog_choices", { p_house: house.id }),
    supabase.rpc("operations_get_catalog_groups", { p_house: house.id }),
    supabase.rpc("operations_get_picker_settings", { p_house: house.id }),
  ]);
  if ([saved, groups, products].some((response) => response.error?.code === "42501")) notFound();
  if (!saved.data || !groups.data || !products.data) throw new Error("Could not load product options.");
  const catalog = products.data as PickerSettings[];
  const groupRows = groups.data as CatalogGroup[];
  const groupById = new Map(groupRows.map((group) => [group.id, group]));
  const counts = new Map<string, number>();
  const keyFor = (kind: CatalogChoice["kind"], label?: string | null, parent = "") =>
    JSON.stringify([kind, parent.trim().toLowerCase(), label?.trim().toLowerCase()]);
  for (const item of catalog) {
    const group = groupById.get(item.group_id ?? "");
    const keys = new Set([
      keyFor("brand", item.brand), keyFor("form", item.form), keyFor("product_line", item.product_line),
      keyFor("department", group?.department), keyFor("category", group?.category, group?.department),
      ...[item.base_unit, item.pack_unit, ...item.units.map((unit) => unit.label)].map((unit) => keyFor("unit", unit)),
    ]);
    for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return <main className="mx-auto max-w-4xl space-y-4 py-6">
    <Link href={root} className="inline-flex min-h-10 items-center underline">Manage products</Link>
    <h1 className="text-2xl font-semibold">Catalog Settings</h1>
    <p>Manage the names your team can choose when setting up products.</p>
    <OptionManager slug={slug} options={catalogOptions(saved.data, groupRows, catalog).map((option) => ({
      ...option, used: counts.get(keyFor(option.kind, option.label, option.parent)) ?? 0,
    }))} />
  </main>;
}
