"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { loadBusinessBySlug } from "@/lib/workspaces/server";

export type LifecycleAction = "archive" | "restore" | "delete";
export type LifecycleResult = { error?: string };

export async function changeProductLifecycle(
  slug: string, product: string, action: LifecycleAction, archived: boolean,
): Promise<LifecycleResult> {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(product)) return { error: "Product unavailable." };
  const house = await loadBusinessBySlug(slug);
  if (!house) return { error: "Workspace unavailable." };
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.rpc("operations_change_product_lifecycle", {
    p_house: house.id, p_product: product, p_action: action,
  });
  if (error?.code === "42501") return { error: "Only workspace owners and managers can manage products." };
  if (error?.code === "22023") return { error: error.message };
  if (error) return { error: "Could not save this change. Try again." };

  const root = `/company/${slug}/operations`;
  for (const path of ["inventory", "inventory/products", "inventory/picker-settings", "staff-station", "hq-station/send"]) {
    revalidatePath(`${root}/${path}`);
  }
  const showArchived = action === "archive" || (action === "delete" && archived);
  redirect(`${root}/inventory/products?change=${action}${showArchived ? "&view=archived" : ""}`);
}
