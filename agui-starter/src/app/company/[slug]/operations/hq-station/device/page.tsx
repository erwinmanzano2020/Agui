import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAuth } from "@/lib/auth/require-auth";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import { DeviceSetup } from "./setup";

export const dynamic = "force-dynamic";

export default async function DeviceSetupPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const root = `/company/${slug}/operations/hq-station`;
  const { supabase } = await requireAuth(`${root}/device`);
  const house = await loadBusinessBySlug(slug);
  if (!house) notFound();
  const { data, error } = await supabase.rpc("operations_hq_device_setup", { p_house: house.id });
  if (error?.code === "42501") notFound();
  if (error || !data) throw new Error("Could not load HQ device setup.");
  return <main className="mx-auto max-w-4xl space-y-5 p-5">
    <Link href={root}>Inventory Control Center</Link>
    <h1 className="text-3xl font-semibold">Shared Inventory Control Center</h1>
    <DeviceSetup slug={slug} data={data} />
  </main>;
}
