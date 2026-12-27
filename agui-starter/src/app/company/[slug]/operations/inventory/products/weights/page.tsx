import { notFound } from "next/navigation";
import { inventoryWorkspaceData, InventoryToolbar } from "../../../inventory-workspace";
import { BoxSetup } from "./setup";

export default async function WeightSetupPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { house, supabase, scope } = await inventoryWorkspaceData(slug);
  if (!scope.canManage) notFound();
  const result = await supabase.rpc("operations_box_setup_options", { p_house: house.id });
  if (result.error || !result.data) throw new Error("Could not load box weight settings.");
  return <>
    <InventoryToolbar title="Set up box weights"><span>All branches</span></InventoryToolbar>
    <BoxSetup slug={slug} products={result.data} />
  </>;
}
