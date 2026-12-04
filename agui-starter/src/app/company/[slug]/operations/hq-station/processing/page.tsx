import { notFound } from "next/navigation";
import { requireAuth } from "@/lib/auth/require-auth";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import { ProcessingStation } from "./processing-station";
import type { ProcessingData } from "@/lib/operations-processing.types";

export const dynamic = "force-dynamic";

export default async function ProcessingPage({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ view?: string; batch?: string }>;
}) {
  const { slug } = await params;
  const { view, batch } = await searchParams;
  const path = `/company/${slug}/operations/hq-station/processing`;
  const { supabase } = await requireAuth(path);
  const house = await loadBusinessBySlug(slug);
  if (!house) notFound();
  const { data, error } = await supabase.rpc("operations_get_processing_work", { p_house: house.id });
  if (error?.code === "42501") notFound();
  if (error || !data) throw new Error("Could not open Processing.");
  return <ProcessingStation key={`${view ?? "new"}:${batch ?? ""}`} slug={slug} data={data as ProcessingData}
    initialView={view === "history" || view === "ongoing" || view === "templates" ? view : "new"} initialBatch={batch} />;
}
