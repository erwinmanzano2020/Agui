import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAuth } from "@/lib/auth/require-auth";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import { stationControl, stationSecondary } from "../station-controls";
import { PhysicalCountForm, PhysicalCountReview } from "./count-form";

export const dynamic = "force-dynamic";

export default async function PhysicalCountPage({ params, searchParams }: {
  params: Promise<{ slug: string }>; searchParams: Promise<{ branch?: string; product?: string }>;
}) {
  const [{ slug }, { branch, product }] = await Promise.all([params, searchParams]);
  const root = `/company/${slug}/operations`;
  const query = new URLSearchParams();
  if (typeof branch === "string") query.set("branch", branch);
  if (typeof product === "string") query.set("product", product);
  const suffix = query.size ? "?" + query.toString() + (query.has("product") ? "#count-stock" : "") : "";
  const { supabase } = await requireAuth(`${root}/physical-count${suffix}`);
  const house = await loadBusinessBySlug(slug);
  if (!house || (branch && !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(branch))) notFound();
  const draft = await supabase.rpc("operations_physical_count_unit_workspace", { p_house: house.id, p_branch: branch || undefined });
  if (draft.error?.code === "42501") notFound();
  if (draft.error || !draft.data) throw new Error("Could not open Physical Count.");
  const initial = draft.data;
  const selected = branch || (initial.branches.length === 1 ? initial.branches[0]?.id : undefined);
  const workspace = selected && !branch
    ? await supabase.rpc("operations_physical_count_unit_workspace", { p_house: house.id, p_branch: selected })
    : draft;
  if (workspace.error || !workspace.data) throw new Error("Could not load the branch count.");
  const data = workspace.data;
  const focusProduct = data.products.find((item: import("@/lib/db.types").PhysicalCountProduct) => item.id === product)?.id;
  return <main className="mx-auto max-w-4xl space-y-5 px-4 py-6">
    <Link className="inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4"
      href={`${root}/hq-station`}>Back to Inventory Control Center</Link>
    <h1 className="text-3xl font-semibold">Physical Count</h1>
    <form method="get" className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-4">
      <label className="min-w-52 flex-1 text-sm font-semibold">Branch
        <select className={stationControl} name="branch" required defaultValue={selected ?? ""}>
          <option value="" disabled>Choose a branch</option>
          {data.branches.map((location: { id: string; name: string }) => <option key={location.id} value={location.id}>{location.name}</option>)}
        </select>
      </label>
      <button className={stationSecondary}>Open branch</button>
    </form>
    {!data.branches.length && <p role="status">You need an assigned branch to count stock.</p>}
    {selected && data.canManage && <section className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
      <h2 className="text-lg font-semibold">Pending review</h2>
      {data.pending.length
        ? data.pending.map((entry: import("@/lib/db.types").PhysicalCountWorkspace["pending"][number]) => <PhysicalCountReview key={entry.id} slug={slug} entry={entry} />)
        : <p className="text-sm text-muted-foreground">No counts waiting for review.</p>}
    </section>}
    {selected && <PhysicalCountForm key={selected + "/" + (focusProduct ?? "")} slug={slug} branch={selected} focusProduct={focusProduct} request={crypto.randomUUID()} products={data.products} />}
  </main>;
}
