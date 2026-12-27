import Link from "next/link";
import { emptyPickerLayout } from "@/lib/operations-picker-layout.types";
import { notFound } from "next/navigation";
import { requireAuth } from "@/lib/auth/require-auth";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import type { PickerProduct } from "../types";
import ReceiveStockForm from "./receive-stock-form";
import styles from "../station-frame.module.css";

export const dynamic = "force-dynamic";

export default async function StaffStation({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const root = `/company/${slug}/operations`;
  const { supabase } = await requireAuth(`${root}/staff-station`);
  const house = await loadBusinessBySlug(slug);
  if (!house) notFound();
  const [{ data, error }, layoutResult, weights] = await Promise.all([
    supabase.rpc("operations_get_picker", { p_house: house.id }),
    supabase.rpc("operations_get_picker_layout", { p_house: house.id }),
    supabase.rpc("operations_box_weight_catalog", { p_house: house.id }),
  ]);
  if (layoutResult.error && layoutResult.error.code !== "PGRST202") notFound();
  const layout = layoutResult.data ?? emptyPickerLayout;
  if (error?.code === "42501") notFound();
  if (error || !data) throw new Error("Could not load Staff Station.");
  if (weights.error) throw new Error("Could not load box weight settings.");
  const products = data.products.map((product: PickerProduct) => ({ ...product, boxWeight: weights.data?.[product.id] }));
  const supplierResult = data.branches.length
    ? await supabase.rpc("operations_delivery_suppliers", { p_house: house.id })
    : null;
  if (supplierResult?.error?.code === "42501") notFound();
  if (supplierResult?.error) throw new Error("Could not load supplier suggestions.");
  const suppliers: string[] = supplierResult?.data ?? [];

  return (
    <main className={styles.page}>
      <header className={styles.standby + " mb-4 flex flex-wrap items-end justify-between gap-3"}>
        <div className="space-y-1">
          <p className="text-sm">{house.brand_name || house.name}</p>
          <h1 className="text-2xl font-semibold">Receive stock</h1>
        </div>
        {data.can_manage && <Link href={`${root}/inventory`} className="inline-flex min-h-11 items-center !text-[color:hsl(var(--fg-hsl))] underline">Inventory</Link>}
      </header>
      {data.branches.length === 0 ? (
        <p>Ask your workspace owner to set up or assign your branch.</p>
      ) : data.products.length === 0 && !data.can_manage ? (
        <p>Ask your workspace owner to add a product to inventory before receiving stock.</p>
      ) : (
        <ReceiveStockForm branches={data.branches} products={products} slug={slug} canManage={data.can_manage} suppliers={suppliers} layout={layout} />
      )}
    </main>
  );
}
