import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAuth } from "@/lib/auth/require-auth";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import { StationTask } from "../station-task";
import { BusinessMark } from "@/components/ui/business-mark";

export const dynamic = "force-dynamic";

export default async function HQStation({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const root = `/company/${slug}/operations`;
  const { supabase } = await requireAuth(`${root}/hq-station`);
  const house = await loadBusinessBySlug(slug);
  if (!house) notFound();
  const { data, error } = await supabase.rpc("operations_get_picker", { p_house: house.id });
  if (error?.code === "42501") notFound();
  if (error || !data) throw new Error("Could not open Inventory Control Center.");
  const { data: deviceSetup } = data.can_manage
    ? await supabase.rpc("operations_hq_device_setup", { p_house: house.id }) : { data: null };
  const businessName = house.brand_name || house.name || "Inventory Control Center";
  return (
    <main className="hq-station-home mx-auto max-w-4xl space-y-6 py-4 sm:py-10">
      <header className="flex items-center gap-3">
        <BusinessMark name={businessName} url={house.logo_url} />
        <div className="min-w-0">
          <h1 className="text-3xl font-semibold">Inventory Control Center</h1>
          <p className="mt-1 flex flex-wrap items-baseline gap-2 text-sm">
            <span className="break-words text-muted-foreground">{businessName}</span>
            {data.branches.length === 1 && <span className="hq-station-branch wrap-anywhere">{data.branches[0].name}</span>}
          </p>
        </div>
      </header>
      <div className="grid auto-rows-fr gap-3 md:grid-cols-3 md:gap-4">
        <StationTask task="receive" href={`${root}/staff-station`} />
        {data.can_manage && <StationTask task="send" href={`${root}/hq-station/send`} />}
        {data.branches.length > 0 && <StationTask task="processing" href={`${root}/hq-station/processing`} />}
      </div>
      <Link className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
        href={`${root}/physical-count`}>Physical Count</Link>
      {data.can_manage && <nav aria-label="Owner tools" className="flex flex-wrap items-center gap-4 border-t border-border pt-3">
        <Link className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
          href={`${root}/inventory`}>Inventory & history</Link>
        <Link className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
          href={`${root}/stock-planning`}>Planning &amp; Intelligence</Link>
        {deviceSetup && <Link className="inline-flex min-h-11 items-center underline" href={`${root}/hq-station/device`}>Device setup</Link>}
      </nav>}
    </main>
  );
}
