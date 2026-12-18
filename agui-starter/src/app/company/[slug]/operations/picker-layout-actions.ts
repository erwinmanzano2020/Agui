"use server";

import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import type { PickerLayoutCard } from "@/lib/operations-picker-layout.types";

function refreshPicker(slug: string) {
  revalidatePath("/hq-device/" + slug);
  revalidatePath("/company/" + slug + "/operations/staff-station");
  revalidatePath("/company/" + slug + "/operations/hq-station/send");
}

export async function savePickerLayout(slug: string, group: string, revision: number, cards: PickerLayoutCard[]) {
  const house = await loadBusinessBySlug(slug);
  if (!house) return { error: "Sign in as a manager for this workspace." };
  const db = await createServerSupabaseClient();
  const { data, error } = await db.rpc("operations_save_picker_layout", {
    p_house: house.id, p_group: group, p_revision: revision, p_cards: cards,
  });
  if (error?.code === "42501") return { error: "Only workspace managers can edit the picker layout." };
  if (error?.code === "22023") return { error: error.message };
  if (error || data === null) return { error: "Could not save the layout. Try again." };
  refreshPicker(slug);
  return { revision: data };
}

export async function savePickerGroupOrder(slug: string, revision: number, keys: string[]) {
  const house = await loadBusinessBySlug(slug);
  if (!house) return { error: "Sign in as a manager for this workspace." };
  const db = await createServerSupabaseClient();
  const { data, error } = await db.rpc("operations_save_picker_group_order", {
    p_house: house.id, p_revision: revision, p_keys: keys,
  });
  if (error?.code === "42501") return { error: "Only workspace managers can edit the picker layout." };
  if (error?.code === "22023") return { error: error.message };
  if (error || data === null) return { error: "Could not save the group order. Try again." };
  refreshPicker(slug);
  return { revision: data };
}
