import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAuth } from "@/lib/auth/require-auth";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import { ReturnForm } from "./return-form";

export const dynamic = "force-dynamic";

export default async function StockReturnPage({ params }: { params: Promise<{ slug: string; release: string }> }) {
  const { slug, release } = await params;
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(release)) notFound();
  const root = `/company/${slug}/operations/inventory`;
  const { supabase } = await requireAuth(`${root}/returns/${release}`);
  const house = await loadBusinessBySlug(slug);
  if (!house) notFound();
  const result = await supabase.rpc("operations_hq_return_details", { p_house: house.id, p_release: release });
  if (result.error?.code === "42501") notFound();
  if (result.error) throw new Error("Could not load this stock release.");
  if (!result.data) notFound();

  return <main className="mx-auto max-w-3xl space-y-4 px-4 py-6">
    <Link href={`${root}?kind=send#movement-history`} className="inline-flex min-h-11 items-center font-semibold underline">Back to Movement History</Link>
    <h1 className="text-3xl font-semibold">Return to HQ</h1>
    <div className="rounded-xl border border-border bg-card p-4">
      <p className="font-semibold">{result.data.destination} → {result.data.branch}</p>
      <p className="text-sm text-muted-foreground">Original release {release.slice(0, 8).toUpperCase()}</p>
    </div>
    <ReturnForm slug={slug} release={release} request={crypto.randomUUID()} lines={result.data.lines} />
  </main>;
}
