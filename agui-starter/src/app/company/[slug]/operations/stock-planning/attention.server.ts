import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db.types";
import { planningCoverage } from "./planning-summary";

type Client = SupabaseClient<Database>;

// Load House rules once even when the launcher lists several branches.
export async function loadAttentionRules(client: Client, house: string) {
  const scope = { p_house: house };
  const [picker, groups, lead] = await Promise.all([
    client.rpc("operations_get_picker", scope),
    client.rpc("operations_planning_groups", scope),
    client.rpc("operations_product_planning_lead", scope),
  ]);
  const products = picker.data?.products;
  const settings = groups.data;
  const overrides = lead.data;
  if (!picker.data?.can_manage || !products || !settings || !overrides) return null;
  return async (branch: string) => {
    const weights = await client.rpc("operations_planning_weights", { ...scope, p_branch: branch });
    return weights.data ? planningCoverage(products, settings, weights.data, overrides) : null;
  };
}
