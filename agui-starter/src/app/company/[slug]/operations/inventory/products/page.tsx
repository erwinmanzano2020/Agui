import Link from "next/link";
import { WorkspacePanel } from "@/components/layout/workspace-frame";
import { DualLabel } from "../../dual-label";
import { planningLines } from "../../dual-units";
import { formatNetKg } from "../../quantity-format";
import { summarizePlanning } from "../../stock-planning/planning-summary";
import { stockBranch } from "../../stock-planning/stock-report";
import { InventoryToolbar, inventoryWorkspaceData } from "../../inventory-workspace";
import styles from "../../inventory-workspace.module.css";
import { notFound } from "next/navigation";
import { requireAuth } from "@/lib/auth/require-auth";
import { stationControl, stationPrimary, stationSecondary } from "../../station-controls";
import type { Database } from "@/lib/db.types";
import { ProductLifecycle } from "./product-lifecycle";
import { ProcessingOnlyControl } from "./processing-only-control";

export const dynamic = "force-dynamic";
type ManagedProduct = Database["public"]["Functions"]["operations_product_lifecycle"]["Returns"][number];

export default async function Products({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ q?: string; saved?: string; view?: string; change?: string; group?: string; category?: string; pack?: string; branch?: string }>;
}) {
  const { slug } = await params;
  const { q, saved, view, change, group, category, pack, branch } = await searchParams;
  const inventory = `/company/${slug}/operations/inventory`;
  await requireAuth(`${inventory}/products`);
  const { house, scope, supabase } = await inventoryWorkspaceData(slug);

  const [{ data, error }, weights, picker] = await Promise.all([
    supabase.rpc("operations_product_lifecycle", { p_house: house.id }),
    supabase.rpc("operations_box_weight_catalog", { p_house: house.id }),
    supabase.rpc("operations_get_picker", { p_house: house.id }),
  ]);
  if (error?.code === "42501") notFound();
  if (error || !data) throw new Error("Could not load products.");
  const selected = scope.canManage && picker.data?.can_manage
    ? stockBranch(scope.branches, picker.data.branches, branch) : undefined;
  if (branch && picker.data?.can_manage && !selected) notFound();
  const args = selected && { p_house: house.id, p_branch: selected.id };
  const [planning, measured] = args ? await Promise.all([
    supabase.rpc("operations_stock_planning", args),
    supabase.rpc("operations_planning_weights", args),
  ]) : [null, null];
  const catalog = new Map(picker.data?.products.map(p=>[p.id,p]));
  const balances = new Map(planning?.data?.products.map(p=>[p.id,p]));
  function available(id: string) {
    const item = balances.get(id);
    if (!item || !planning?.data || !measured?.data) return <span>Unavailable</span>;
    const members = [{item, catalog:catalog.get(id)}];
    const summary = summarizePlanning(members, undefined, planning.data.today, measured.data);
    return <DualLabel lines={planningLines(members, measured.data, summary).stock}/>;
  }
  const search = typeof q === "string" ? q.trim().slice(0, 120).toLowerCase() : "";
  const archived = view === "archived";
  const allProducts = data as ManagedProduct[];
  const savedItem = allProducts.find((item) => item.id === saved && !item.archived);
  const groupFilter = savedItem?.group_id ?? group;
  const categories = [...new Set(allProducts.filter(p => p.archived===archived && p.category).map(p => p.category!))].sort();
  const packs = { fixed: "Fixed weight", variable: "Variable weight", count: "Count only" };
  const state = new URLSearchParams();
  for (const [k,v] of Object.entries({ q, category, pack, view, branch, group: groupFilter })) if (v && typeof v==="string") state.set(k,v);
  function target(k:string,v:string) {
    const next = new URLSearchParams(state);
    if (v) next.set(k,v); else next.delete(k);
    if (k==="view") { next.delete("category"); next.delete("group"); }
    return inventory+"/products?"+next;
  }
  const products = allProducts.filter((product) => product.archived === archived &&
    (!category || product.category===category) &&
    (!pack || !weights.data || (weights.data[product.id]?.mode ?? "count")===pack) &&
    (!groupFilter || product.group_id === groupFilter) &&
    [product.name, product.sku, product.category, product.section].some((value) => value?.toLowerCase().includes(search)));
  const feedback = {
    archive: "Product archived. Stock and history are still in Inventory.",
    restore: "Product restored to the active catalog.",
    delete: "Unused product deleted.",
  };
  const message = change === "archive" || change === "restore" || change === "delete" ? feedback[change] : null;

  return <>
    <WorkspacePanel>
      <section><h2>Status</h2>
        <Link href={target("view","")} aria-current={!archived?"page":undefined}>Active</Link>
        <Link href={target("view","archived")} aria-current={archived?"page":undefined}>Archived</Link>
      </section>
      {weights.data && <section><h2>Packaging</h2>
        <Link href={target("pack","")} aria-current={!pack?"page":undefined}>All products</Link>
        {Object.entries(packs).map(([id,label])=><Link key={id} href={target("pack",id)} aria-current={pack===id?"page":undefined}>{label}</Link>)}
      </section>}
      <section><h2>Categories</h2>
        <Link href={target("category","")} aria-current={!category?"page":undefined}>All categories</Link>
        {categories.map(label=><Link key={label} href={target("category",label)} aria-current={category===label?"page":undefined}>{label}</Link>)}
      </section>
    </WorkspacePanel>
    <InventoryToolbar title="Products">
      <form action={inventory+"/products"} className="flex flex-wrap items-center gap-2">
        {[...state].filter(([k])=>k!=="q").map(([name,value])=><input key={name} type="hidden" name={name} value={value}/>)}
        <input key={q} className={stationControl+" !w-auto"} type="search" name="q" aria-label="Find a product" maxLength={120}
          defaultValue={typeof q==="string"?q:""} placeholder="Name, SKU or group" />
        <button className={stationSecondary}>Search</button>
        <Link href={inventory+"/products/new"} className={stationPrimary}>Add product</Link>
      </form>
    </InventoryToolbar>
    <main className={styles.content+" space-y-3"}>
    {weights.error && <p role="status">Packaging filters unavailable.</p>}
    {saved === "1" && <p role="status">Product changes saved.</p>}
    {savedItem && <p role="status">{savedItem.name} saved.</p>}
    {groupFilter && <p>Showing {products[0]?.section ?? "one group"} · <Link href={inventory + "/products"} className="underline">Show all products</Link></p>}
    {message && <p role="status">{message}</p>}
    {(search||pack||category) && <p>{products.length} products · <Link href={inventory+"/products"+(archived?"?view=archived":"")} className="underline">Clear filters</Link></p>}
    {products.length ? <div className={styles.productList}><table className={styles.table}>
      <thead><tr><th>Product</th><th>Category</th><th>Tracking</th><th>Pack size</th>
        {selected && <th>Available now · {selected.name}</th>}<th>Actions</th></tr></thead>
      <tbody>{products.map((product) => {
        const detail = catalog.get(product.id);
        const weight = weights.data?.[product.id];
        const size = [detail?.pack_size, detail?.pack_unit].filter(Boolean).join(" ");
        const packLabel = weight?.mode === "fixed" && weight.fixed_g ? formatNetKg(weight.fixed_g)
          : weight?.mode === "variable" ? "Per box" : detail?.pack_size ? size : product.base_unit;
        return <tr key={product.id} id={"product-" + product.id} tabIndex={-1}
        className={product.id === saved ? "bg-muted" : ""}>
        <td>
          <p className="font-medium">{product.name}</p>
          <p className="text-sm">{[product.sku, product.group_id ? product.section : "No product group", product.base_unit].filter(Boolean).join(" · ")}</p>
          {!product.archived && <ProcessingOnlyControl slug={slug} id={product.id} enabled={product.processing_only} />}
        </td>
        <td>{product.category || "—"}</td>
        <td>{weights.data ? packs[weight?.mode ?? "count"] : "Unavailable"}</td>
        <td>{packLabel}</td>
        {selected && <td>{balances.has(product.id) && measured?.data ? <Link prefetch={false} href={`/company/${slug}/operations/stock-planning?branch=${selected.id}&item=${product.id}`}
          aria-label={"Stock planning for " + product.name}>{available(product.id)}</Link> : "Unavailable"}</td>}
        <td><div className="flex flex-wrap gap-2">
          {!product.archived && <Link href={`${inventory}/products/${product.id}/edit`} className={stationSecondary} aria-label={`Edit ${product.name}`}>Edit</Link>}
          {!product.archived && <Link href={inventory + "/products/new?copy=" + product.id} className={stationSecondary}
            aria-label={"Copy product setup for " + product.name}>Copy product setup</Link>}
          <ProductLifecycle key={product.archived ? "archived" : "active"} slug={slug} product={product} />
        </div></td>
      </tr>})}</tbody>
    </table></div> : <p>{search ? "No products match that search." : archived ? "No archived products." : "No active products yet."}</p>}
  </main></>;
}
