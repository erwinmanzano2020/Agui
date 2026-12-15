import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireAuth } from "@/lib/auth/require-auth";
import type { Database } from "@/lib/db.types";
import type { HeldStock, ProcessingData } from "@/lib/operations-processing.types";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import { MovementHistory, type MovementFilters } from "./movement-history";
import { formatStockQuantity, formatUnitLabel } from "../quantity-format";
import { stationPrimary, stationSecondary } from "../station-controls";
import { BusinessMark } from "@/components/ui/business-mark";

export const dynamic = "force-dynamic";

type Inventory = Database["public"]["Functions"]["operations_inventory_deliveries"]["Returns"];
const amount = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 3 });

export default async function OperationsInventory({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<MovementFilters & { productAdded?: string }>;
}) {
  const { slug } = await params;
  const filters = await searchParams;
  const root = `/company/${slug}/operations`;
  const query = new URLSearchParams();
  for (const key of ["kind", "branch", "q"] as const) {
    if (typeof filters[key] === "string") query.set(key, filters[key]);
  }
  const suffix = query.size ? "?" + query.toString() + "#movement-history" : "";
  const { supabase } = await requireAuth(`${root}/inventory${suffix}`);
  const house = await loadBusinessBySlug(slug);
  if (!house) notFound();

  const [{ data, error }, { data: heldData, error: heldError }, dispatch, processing, imported, counts, returns, decisions] = await Promise.all([
    supabase.rpc("operations_inventory_deliveries", { p_house: house.id }),
    supabase.rpc("operations_get_processing_held_stock", { p_house: house.id }),
    supabase.rpc("operations_get_hq_dispatch", { p_house: house.id }),
    supabase.rpc("operations_get_processing_work", { p_house: house.id }),
    supabase.rpc("operations_imported_hq_history", { p_house: house.id }),
    supabase.rpc("operations_physical_count_history", { p_house: house.id }),
    supabase.rpc("operations_hq_return_history", { p_house: house.id }),
    supabase.rpc("operations_hq_return_decision_history", { p_house: house.id }),
  ]);
  if (error?.code === "42501") redirect(`${root}/staff-station`);
  if (error || heldError || dispatch.error || processing.error || imported.error || counts.error || returns.error || (decisions.error && decisions.error.code !== "PGRST202") || !data || !heldData || !dispatch.data || !processing.data) {
    throw new Error("Could not load inventory.");
  }
  const { balances, deliveries } = data as Inventory;
  const held = heldData as HeldStock[];
  const production = processing.data as ProcessingData;
  const products = new Map(production.products.map((product) => [product.id, product]));
  const quantity = (id: string, value: number, unit: string) => {
    const product = products.get(id);
    return product ? formatStockQuantity(product, value, unit) : `${amount.format(value)} ${formatUnitLabel(unit, value)}`;
  };

  return (
    <main className="mx-auto max-w-5xl space-y-6 py-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <BusinessMark name={house.brand_name || house.name || "Inventory"} url={house.logo_url} />
          <div className="min-w-0">
            <p className="text-sm [overflow-wrap:anywhere]">{house.brand_name || house.name} · Operations</p>
            <h1 className="text-2xl font-semibold">Inventory</h1>
          </div>
        </div>
        <nav aria-label="Stock operations" className="flex flex-wrap gap-3">
          <Link className={stationSecondary + " inline-flex items-center"}
            href={`${root}/hq-station`}>Inventory Control Center</Link>
          <Link className={stationSecondary + " inline-flex items-center"}
            href={`${root}/physical-count`}>Physical Count</Link>
          <Link className={stationSecondary + " inline-flex items-center"}
            href={`${root}/stock-planning`}>Planning &amp; Intelligence</Link>
          <Link className={stationPrimary + " inline-flex items-center"}
            href={`${root}/staff-station`}>Receive stock</Link>
        </nav>
      </header>
      <nav aria-label="Product catalog" className="flex flex-wrap items-center gap-x-4 gap-y-1 border-y border-border py-1 text-sm">
        <span className="font-semibold">Product catalog</span>
        <Link className="inline-flex min-h-11 items-center !text-[color:hsl(var(--fg-hsl))] underline" href={`${root}/inventory/products`}>Manage products</Link>
        <Link className="inline-flex min-h-11 items-center !text-[color:hsl(var(--fg-hsl))] underline" href={`${root}/inventory/products/new`}>Add product</Link>
        <Link className="inline-flex min-h-11 items-center !text-[color:hsl(var(--fg-hsl))] underline" href={`${root}/inventory/picker-settings`}>Groups &amp; units</Link>
      </nav>
      {filters.productAdded === "1" && <p role="status" className="rounded-lg border border-border bg-[hsl(var(--bg-hsl))] p-4">
        Product added. It’s ready to select in Receive stock.
      </p>}
      <section aria-labelledby="stock-heading" className="rounded-xl border border-border bg-[hsl(var(--bg-hsl))] p-5">
        <h2 id="stock-heading" className="text-lg font-semibold">Stock balance</h2>
        <p className="mt-1 text-sm">Available stock after receiving, processing, releases, and returns.</p>
        {balances.length === 0 ? <div className="mt-4 space-y-2">
          <p>No stock has been received yet.</p>
          <Link className="inline-flex min-h-11 items-center !text-[color:hsl(var(--fg-hsl))] underline" href={`${root}/staff-station`}>Receive your first delivery</Link>
        </div> : (
          <ul className="mt-3 divide-y divide-border">
            {balances.map((item) => (
              <li className="flex flex-wrap items-center justify-between gap-2 py-3"
                key={`${item.branch_id}/${item.house_item_id}`}>
                <div className="min-w-0 [overflow-wrap:anywhere]"><Link className="font-medium underline decoration-border hover:decoration-current" href={`${root}/stock-planning?branch=${item.branch_id}&item=${item.house_item_id}`}>{item.product_name}</Link><p className="text-sm">{item.branch_name}{item.sku ? ` · ${item.sku}` : ""}</p></div>
                <p className="font-semibold tabular-nums">{quantity(item.house_item_id, item.quantity, item.unit)}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
      {held.length > 0 && <section aria-labelledby="held-heading" className="rounded-xl border border-border bg-card p-5">
        <h2 id="held-heading" className="text-lg font-semibold">In processing</h2>
        <p className="mt-1 text-sm">Materials set aside for open batches.</p>
        <ul className="mt-2 divide-y divide-border">
          {held.map((row) => <li key={`${row.batch_id}/${row.product_id}/${row.unit}`} className="flex flex-wrap justify-between gap-2 py-3">
            <div><p>{row.product_name}</p><Link className="text-sm underline" href={`${root}/hq-station/processing?batch=${row.batch_id}`}>
              {row.batch_name} · {row.branch_name}
            </Link></div>
            <p className="font-semibold">{quantity(row.product_id, row.quantity, row.unit)}</p>
          </li>)}
        </ul>
      </section>}
      <MovementHistory slug={slug} root={root} filters={filters} deliveries={deliveries} releases={dispatch.data.releases}
        processing={production} imported={imported.data ?? []} counts={counts.data ?? []} returns={returns.data ?? []} decisions={decisions.data ?? []} />
    </main>
  );
}
