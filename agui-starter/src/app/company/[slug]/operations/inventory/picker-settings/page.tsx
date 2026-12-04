import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAuth } from "@/lib/auth/require-auth";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import type { PickerSettings } from "../../types";
import { PickerSettingsForm } from "./picker-settings-form";

export const dynamic = "force-dynamic";

export default async function PickerSettingsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const root = `/company/${slug}/operations`;
  const { supabase } = await requireAuth(`${root}/inventory/picker-settings`);
  const house = await loadBusinessBySlug(slug);
  if (!house) notFound();

  const { data, error } = await supabase.rpc("operations_get_picker_settings", { p_house: house.id });
  if (error?.code === "42501") notFound();
  if (error || !data) throw new Error("Could not load product settings.");

  return (
    <main className="mx-auto max-w-2xl space-y-5 py-6 font-sans">
      <Link href={`${root}/inventory`} className="inline-flex min-h-10 items-center underline">Inventory</Link>
      <h1 className="text-2xl font-semibold">Product groups &amp; units</h1>
      <PickerSettingsForm slug={slug} products={data as PickerSettings[]} />
    </main>
  );
}
