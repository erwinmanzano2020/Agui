"use server";

import { revalidatePath } from "next/cache";
import { requireAuth } from "@/lib/auth/require-auth";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import type { BoxSetupChange } from "@/lib/db.types";

export async function saveBoxSetup(slug: string, changes: BoxSetupChange[]) {
  const root = "/company/" + slug + "/operations";
  const { supabase } = await requireAuth(root + "/inventory/products/weights");
  const house = await loadBusinessBySlug(slug);
  if (!house) return false;
  const { data, error } = await supabase.rpc("operations_apply_box_setup", { p_house: house.id, p_changes: changes });
  if (error || data !== changes.length) return false;
  revalidatePath(root, "layout");
  return true;
}
