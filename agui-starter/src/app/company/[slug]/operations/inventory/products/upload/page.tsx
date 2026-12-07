import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAuth } from "@/lib/auth/require-auth";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import { UploadProducts } from "./upload-products";

export const dynamic = "force-dynamic";

export default async function ProductUploadPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const products = `/company/${slug}/operations/inventory/products`;
  const { supabase } = await requireAuth(`${products}/upload`);
  const house = await loadBusinessBySlug(slug);
  if (!house) notFound();
  const { error } = await supabase.rpc("operations_get_catalog_groups", { p_house: house.id });
  if (error?.code === "42501") notFound();
  if (error) throw new Error("Could not load product upload.");
  return <main className="mx-auto max-w-4xl space-y-5 px-4 py-6 font-sans">
    <Link href={products} className="inline-flex min-h-10 items-center underline">Manage products</Link>
    <h1 className="text-2xl font-semibold">Upload products</h1>
    <UploadProducts slug={slug} />
  </main>;
}
