"use server";

import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import type { PickerSettings } from "../../types";

export async function savePickerSettings(slug: string, data: {
  product: string;
  category: string;
  section: string;
  order: string;
  caption: string;
  baseWhole: boolean;
  units: PickerSettings["units"];
}): Promise<{ ok: true } | { error: string }> {
  if (!/^\d{1,4}$/.test(data.order)) return { error: "Group position must be a whole number from 0 to 9999." };
  const house = await loadBusinessBySlug(slug);
  if (!house) return { error: "We could not open this workspace." };
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.rpc("operations_save_picker_settings", {
    p_house: house.id, p_product: data.product, p_category: data.category, p_section: data.section,
    p_order: Number(data.order), p_caption: data.caption,
    p_base_whole: data.baseWhole, p_units: data.units,
  });
  if (error?.code === "42501") return { error: "Only the workspace owner or manager can change these settings." };
  if (error?.code === "22023") return { error: "Check for repeated unit names, missing amounts, or fractions on whole-count items." };
  if (error) return { error: "We could not confirm the save. Try again." };
  const root = `/company/${slug}/operations`;
  revalidatePath(`${root}/inventory/picker-settings`);
  revalidatePath(`${root}/staff-station`);
  return { ok: true };
}
