import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAuth } from "@/lib/auth/require-auth";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import { catalogOptions } from "../catalog-options";
import { OptionManager } from "./option-manager";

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
  return <main className="mx-auto max-w-4xl space-y-4 py-6">
    <Link href={root} className="inline-flex min-h-10 items-center underline">Manage products</Link>
    <h1 className="text-2xl font-semibold">Product options</h1>
    <p>Add the names your team can choose when setting up products.</p>
    <OptionManager slug={slug} options={catalogOptions(saved.data, groups.data, products.data)} />
  </main>;
}
