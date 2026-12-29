import { notFound } from "next/navigation";
import { requireAuth } from "@/lib/auth/require-auth";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import type { PhysicalCountUnitWorkspace, PhysicalCountWorkspace } from "@/lib/db.types";
import Link from "next/link";
import { WorkspacePanel } from "@/components/layout/workspace-frame";
import { PhysicalCountForm, PhysicalCountReview } from "./count-form";
import { StationTouchFields } from "../station-touch-fields";
import { InventoryToolbar, InventoryWorkspace } from "../inventory-workspace";
import styles from "../inventory-workspace.module.css";

export const dynamic = "force-dynamic";

export default async function PhysicalCountPage({ params, searchParams }: {
  params: Promise<{ slug: string }>; searchParams: Promise<{ branch?: string; product?: string; review?: string }>;
}) {
  const [{ slug }, { branch, product, review }] = await Promise.all([params, searchParams]);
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
  const branches: PhysicalCountWorkspace["branches"] = initial.branches;
  const selected = branch || branches.find((location) => location.name.toLowerCase() === "hq")?.id || branches[0]?.id;
  const workspace = selected && !branch
    ? await supabase.rpc("operations_physical_count_unit_workspace", { p_house: house.id, p_branch: selected })
    : draft;
  if (workspace.error || !workspace.data) throw new Error("Could not load the branch count.");
  const data: PhysicalCountUnitWorkspace = workspace.data;
  const focusProduct = data.products.find((item: import("@/lib/db.types").PhysicalCountProduct) => item.id === product)?.id;
  const pending = data.pending.find(entry => entry.id === review);
  return <InventoryWorkspace slug={slug} pending={data.pending.length}>
    <InventoryToolbar title={data.canManage ? "Count review" : "Physical count"}><span>{data.pending.length} pending</span></InventoryToolbar>
    <WorkspacePanel>
      {data.canManage && <section><h2>Pending review</h2>
        {data.pending.map(entry => <Link key={entry.id} aria-current={review===entry.id?"page":undefined}
          href={root + "/physical-count?branch=" + selected + "&review=" + entry.id + "#pending-review"}>
          <span>{entry.id.slice(0,8).toUpperCase()}<small className="block">{entry.countedBy} · {new Intl.DateTimeFormat("en-PH",{timeStyle:"short",timeZone:"Asia/Manila"}).format(new Date(entry.submittedAt))}</small></span>
        </Link>)}
        {!data.pending.length && <p className="px-3 text-sm text-muted-foreground">No counts pending</p>}
        {review && <Link href={root + "/physical-count?branch=" + selected}>All counts</Link>}
      </section>}
      <section><h2>Stock count</h2><a href="#count-stock">Count stock</a></section>
    </WorkspacePanel>
    <div data-count-entry className={styles.content + " space-y-4"}>
      <StationTouchFields count/>
    {!data.branches.length && <p role="status">You need an assigned branch to count stock.</p>}
    {selected && data.canManage && <section id="pending-review" className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
      <h2 className="text-lg font-semibold">Pending review</h2>
      {data.pending.length
        ? (pending ? [pending] : data.pending).map((entry) => <PhysicalCountReview key={entry.id} expanded={entry.id===review} slug={slug} entry={entry} />)
        : <p className="text-sm text-muted-foreground">No counts waiting for review.</p>}
    </section>}
    {selected && <PhysicalCountForm key={selected + "/" + (focusProduct ?? "")} slug={slug} branch={selected} focusProduct={focusProduct} request={crypto.randomUUID()} products={data.products} />}
    </div>
  </InventoryWorkspace>;
}
