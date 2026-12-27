import { emptyPickerLayout } from "@/lib/operations-picker-layout.types";
import { notFound } from "next/navigation";
import { requireAuth } from "@/lib/auth/require-auth";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import type { HQDispatch, PickerProduct } from "../../types";
import { DispatchForm } from "./dispatch-form";
import styles from "../../station-frame.module.css";

export const dynamic = "force-dynamic";

export default async function HQSend({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ view?: string }>;
}) {
  const { slug } = await params;
  const { view } = await searchParams;
  const root = `/company/${slug}/operations/hq-station`;
  const { supabase } = await requireAuth(`${root}/send`);
  const house = await loadBusinessBySlug(slug);
  if (!house) notFound();
  const [{ data, error }, layoutResult, weights] = await Promise.all([
    supabase.rpc("operations_get_hq_dispatch", { p_house: house.id }),
    supabase.rpc("operations_get_picker_layout", { p_house: house.id }),
    supabase.rpc("operations_box_weight_catalog", { p_house: house.id }),
  ]);
  if (layoutResult.error && layoutResult.error.code !== "PGRST202") notFound();
  const layout = layoutResult.data ?? emptyPickerLayout;
  if (error?.code === "42501") notFound();
  if (error || !data) throw new Error("Could not load HQ dispatch.");
  if (weights.error) throw new Error("Could not load box weight settings.");
  const progress = Object.fromEntries(await Promise.all(data.branches.map(async ({ id }: { id: string }) => {
    const result = await supabase.rpc("operations_planning_weights", { p_house: house.id, p_branch: id });
    if (result.error) throw new Error("Could not load current box balances.");
    return [id, result.data] as const;
  })));
  const dispatch: HQDispatch = { ...data, products: data.products.map((product: PickerProduct) => ({ ...product, boxWeight: weights.data?.[product.id] })) };
  const date = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });
  return (
    <main className={styles.page}>
      <h1 className={styles.standby + " mb-4 text-2xl font-semibold"}>Send stock</h1>
      {dispatch.branches.length ? <DispatchForm progress={progress} slug={slug} data={dispatch} startInHistory={view === "history"} layout={layout} /> : <p>Add an HQ branch before releasing stock.</p>}
      <section aria-labelledby="release-history" className={styles.standby + " mt-6 scroll-mt-24 space-y-3 rounded-xl border border-border bg-card p-5 shadow-sm"}>
        <h2 id="release-history" className="text-lg font-semibold">Release history</h2>
        {dispatch.releases.length === 0 ? <p>No stock released yet.</p> : (
          <ul className="divide-y divide-border">
            {dispatch.releases.map((release) => <li key={release.id} className="space-y-1 py-3">
              <p className="font-semibold">{release.destination} · Released</p>
              <p className="text-sm">{release.branch} · Release {release.id.slice(0,8).toUpperCase()} · {date.format(new Date(release.released_at))} PHT</p>
              {release.dispatcher && <p className="text-sm">Released by {release.dispatcher}</p>}
              {release.handoff && <p className="break-words text-sm">
                Prepared by {release.handoff.prepared_by} · Checked by {release.handoff.checked_by} · {release.handoff.mode === "delivery" ? "Delivery" : "Pickup"} · {release.handoff.to}
              </p>}
              <ul>{release.lines.map((line, index) => <li key={index}>{line.name} · {line.display}</li>)}</ul>
            </li>)}
          </ul>
        )}
      </section>
    </main>
  );
}
