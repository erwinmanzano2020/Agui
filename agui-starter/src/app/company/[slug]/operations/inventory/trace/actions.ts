"use server";

import { revalidatePath } from "next/cache";
import { inventoryWorkspaceData } from "../../inventory-workspace";

export async function correctOutput(slug: string, args: {
  branch: string; work: string; product: string; request: string; output: number; balance: number; target: number; reason: string;
}) {
  const { scope, house, supabase } = await inventoryWorkspaceData(slug);
  if (!scope.canManage || !scope.branches.some(b=>b.id===args.branch)) return "Manager access required.";
  const { error } = await supabase.rpc("operations_correct_output", {
    p_house:house.id, p_branch:args.branch, p_work:args.work, p_product:args.product, p_request:args.request,
    p_expected_output:args.output, p_expected_balance:args.balance, p_target:args.target, p_reason:args.reason,
  });
  if (error) return error.code === "OPC01" ? "Stock or output changed. Reload and check the tally."
    : error.code === "42501" ? "Batch unavailable or permission changed."
    : "Could not confirm the correction. Check the stock card, units and batch before retrying.";
  revalidatePath("/company/"+slug+"/operations", "layout");
  revalidatePath("/hq-device/"+slug);
  return "";
}
