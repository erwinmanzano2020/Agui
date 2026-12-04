"use server";

import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import type { WorkRequest } from "@/lib/operations-processing.types";

export type TemplateState = { error?: string; saved?: string };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const refresh = (slug: string) => {
  const root = `/company/${slug}/operations`;
  revalidatePath(`${root}/hq-station/processing`);
  revalidatePath(`${root}/hq-station/send`);
  revalidatePath(`${root}/inventory`);
  revalidatePath(`${root}/inventory/products`);
};

export async function createTemplate(slug: string, _state: TemplateState, form: FormData): Promise<TemplateState> {
  const name = String(form.get("name") ?? "").trim();
  const output = String(form.get("output") ?? "");
  const materials = form.getAll("materials").map(String);
  const stages = String(form.get("stages") ?? "").split(",").map((stage) => stage.trim()).filter(Boolean);
  if (!name || !uuid.test(output) || !materials.length || materials.some((id) => !uuid.test(id))) {
    return { error: "Enter a name, choose a finished product, and select its materials." };
  }
  const house = await loadBusinessBySlug(slug);
  if (!house) return { error: "Workspace unavailable." };
  const supabase = await createServerSupabaseClient();
  const { error, data } = await supabase.rpc("operations_create_staged_processing_template", {
    p_house: house.id, p_name: name, p_output: output, p_materials: materials, p_stages: stages,
  });
  if (error?.code === "23505") return { error: "A template with that name already exists." };
  if (error?.code === "22023" || error?.code === "42501") return { error: error.message };
  if (error || !data) return { error: "Could not save the processing template." };
  refresh(slug);
  return { saved: data };
}

export async function saveWork(slug: string, input: WorkRequest) {
  if (![input.p_request, input.p_branch, input.p_work].every((value) => uuid.test(value))
    || (input.p_template !== null && !uuid.test(input.p_template))) {
    return { error: "Choose a branch and a process." };
  }
  const house = await loadBusinessBySlug(slug);
  if (!house) return { error: "Workspace unavailable." };
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("operations_change_processing_work", { ...input, p_house: house.id });
  if (error?.code === "40001") return { error: error.message, stale: true };
  if (error && ["22023", "23514", "23505", "42501"].includes(error.code)) return { error: error.message };
  if (error || typeof data !== "number") return { error: "Could not confirm the save. Try again with the same batch." };
  refresh(slug);
  return { revision: data };
}

export async function saveProcessingOnly(slug: string, product: string, enabled: boolean) {
  if (!uuid.test(product)) return { error: "Product unavailable." };
  const house = await loadBusinessBySlug(slug);
  if (!house) return { error: "Workspace unavailable." };
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.rpc("operations_set_processing_only", {
    p_house: house.id, p_product: product, p_enabled: enabled,
  });
  if (error) return { error: "Could not update the product’s dispatch setting." };
  refresh(slug);
  return {};
}
