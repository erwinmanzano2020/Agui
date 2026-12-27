import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAuth } from "@/lib/auth/require-auth";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import { stationControl, stationPrimary, stationSecondary } from "../../station-controls";
import type { Database } from "@/lib/db.types";
import { ProductLifecycle } from "./product-lifecycle";
import { ProcessingOnlyControl } from "./processing-only-control";

export const dynamic = "force-dynamic";
type ManagedProduct = Database["public"]["Functions"]["operations_product_lifecycle"]["Returns"][number];

export default async function Products({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ q?: string; saved?: string; view?: string; change?: string; group?: string }>;
}) {
  const { slug } = await params;
  const { q, saved, view, change, group } = await searchParams;
  const inventory = `/company/${slug}/operations/inventory`;
  const { supabase } = await requireAuth(`${inventory}/products`);
  const house = await loadBusinessBySlug(slug);
  if (!house) notFound();

  const { data, error } = await supabase.rpc("operations_product_lifecycle", { p_house: house.id });
  if (error?.code === "42501") notFound();
  if (error || !data) throw new Error("Could not load products.");
  const search = typeof q === "string" ? q.trim().slice(0, 120).toLowerCase() : "";
  const archived = view === "archived";
  const allProducts = data as ManagedProduct[];
  const savedItem = allProducts.find((item) => item.id === saved && !item.archived);
  const groupFilter = savedItem?.group_id ?? group;
  const products = allProducts.filter((product) => product.archived === archived &&
    (!groupFilter || product.group_id === groupFilter) &&
    [product.name, product.sku, product.category, product.section].some((value) => value?.toLowerCase().includes(search)));
  const feedback = {
    archive: "Product archived. Stock and history are still in Inventory.",
    restore: "Product restored to the active catalog.",
    delete: "Unused product deleted.",
  };
  const message = change === "archive" || change === "restore" || change === "delete" ? feedback[change] : null;

  return <main className="mx-auto max-w-4xl space-y-5 py-6 font-sans">
    <Link href={inventory} className="inline-flex min-h-10 items-center underline">Inventory</Link>
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-semibold">Manage products</h1>
      <div className="flex flex-wrap gap-2">
        <Link href={inventory + "/products/weights"} className={stationSecondary}>Set up box weights</Link>
        <Link href={inventory + "/products/bulk"} className={stationSecondary}>Bulk edit</Link>
        <Link href={inventory + "/products/options"} className={stationSecondary}>Catalog Settings</Link>
        <Link href={inventory + "/products/groups"} className={stationSecondary}>Manage Product Groups</Link>
        <Link href={`${inventory}/products/upload`} className={`inline-flex items-center ${stationSecondary}`}>Upload products</Link>
        <Link href={`${inventory}/products/new`} className={`inline-flex items-center ${stationPrimary} !text-[color:hsl(var(--bg-hsl))]`}>Add product</Link>
      </div>
    </header>
    {saved === "1" && <p role="status">Product changes saved.</p>}
    {savedItem && <p role="status">{savedItem.name} saved.</p>}
    {groupFilter && <p>Showing {products[0]?.section ?? "one group"} · <Link href={inventory + "/products"} className="underline">Show all products</Link></p>}
    {message && <p role="status">{message}</p>}
    <nav aria-label="Product status" className="flex gap-2">
      <Link href={`${inventory}/products`} aria-current={archived ? undefined : "page"}
        className={`${stationSecondary} aria-[current=page]:bg-muted aria-[current=page]:font-semibold`}>Active</Link>
      <Link href={`${inventory}/products?view=archived`} aria-current={archived ? "page" : undefined}
        className={`${stationSecondary} aria-[current=page]:bg-muted aria-[current=page]:font-semibold`}>Archived</Link>
    </nav>
    <form action={`${inventory}/products`} className="flex flex-wrap items-end gap-2">
      {groupFilter && <input type="hidden" name="group" value={groupFilter} />}
      {archived && <input type="hidden" name="view" value="archived" />}
      <label className="block min-w-48 flex-1 text-sm font-medium">Find a product
        <input name="q" type="search" maxLength={120} defaultValue={typeof q === "string" ? q : ""} className={stationControl}
          placeholder="Search by name, SKU, or group" />
      </label>
      <button className={stationSecondary}>Search</button>
    </form>
    {products.length ? <ul className="divide-y divide-border rounded-xl border border-border">
      {products.map((product) => <li key={product.id} id={"product-" + product.id} tabIndex={-1}
        className={"flex flex-wrap items-center justify-between gap-3 p-3 " + (product.id === saved ? "bg-muted" : "")}>
        <div className="min-w-0 break-words">
          <p className="font-medium">{product.name}</p>
          <p className="text-sm">{[product.sku, product.group_id ? product.section : "No product group", product.base_unit].filter(Boolean).join(" · ")}</p>
          {!product.archived && <ProcessingOnlyControl slug={slug} id={product.id} enabled={product.processing_only} />}
        </div>
        <div className="flex flex-wrap gap-2">
          {!product.archived && <Link href={`${inventory}/products/${product.id}/edit`} className={stationSecondary} aria-label={`Edit ${product.name}`}>Edit</Link>}
          {!product.archived && <Link href={inventory + "/products/new?copy=" + product.id} className={stationSecondary}
            aria-label={"Copy product setup for " + product.name}>Copy product setup</Link>}
          <ProductLifecycle key={product.archived ? "archived" : "active"} slug={slug} product={product} />
        </div>
      </li>)}
    </ul> : <p>{search ? "No products match that search." : archived ? "No archived products." : "No active products yet."}</p>}
  </main>;
}
