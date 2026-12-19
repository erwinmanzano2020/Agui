"use server";

import { revalidatePath } from "next/cache";
import type { CatalogBulkRow, CatalogChoice, Json } from "@/lib/db.types";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import { catalogOptionKinds } from "./catalog-options";

type Result = { error?: string; message?: string; option?: CatalogChoice; group?: string };
const id = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function refreshCatalog(slug: string) {
  revalidatePath("/company/" + slug + "/operations", "layout");
  revalidatePath("/hq-device/" + slug);
}

export async function addCatalogOption(slug: string, _state: Result, form: FormData): Promise<Result> {
  const kind = catalogOptionKinds.find(([value]) => value === form.get("kind"))?.[0];
  const label = String(form.get("label") ?? "").trim();
  const parent = kind === "category" ? String(form.get("parent") ?? "").trim() : "";
  if (!kind || !label || label.length > (kind === "unit" ? 30 : 80) || parent.length > 80) {
    return { error: "Choose an option type and enter a name." };
  }
  const house = await loadBusinessBySlug(slug);
  if (!house) return { error: "Workspace unavailable." };
  const db = await createServerSupabaseClient();
  const { data, error } = await db.rpc("operations_add_catalog_choice", {
    p_house: house.id, p_kind: kind, p_parent: parent, p_label: label,
  });
  if (error?.code === "42501") return { error: "Inventory management access required." };
  if (error) return { error: error.code === "22023" ? error.message : "Could not save the option." };
  const normalizedParent = parent.toLowerCase();
  if (!data) {
    const { data: existing, error: readError } = await db.rpc("operations_catalog_choices", { p_house: house.id });
    if (readError) return { error: "Could not read the matching option." };
    const option = (existing as CatalogChoice[] | null)?.find((item) => !item.archived && item.kind === kind
      && item.parent === normalizedParent && item.label.toLowerCase() === label.toLowerCase());
    return option ? { message: "That option already exists.", option } : { error: "Choose an active catalog option." };
  }
  refreshCatalog(slug);
  return { message: "Option saved.", option: { kind, label, parent: normalizedParent } };
}

export async function changeCatalogOption(slug: string, option: CatalogChoice, action: string, target: string): Promise<Result> {
  const house = await loadBusinessBySlug(slug);
  if (!house) return { error: "Workspace unavailable." };
  const db = await createServerSupabaseClient();
  const { error } = await db.rpc("operations_change_catalog_choice", {
    p_house: house.id, p_kind: option.kind, p_parent: option.parent, p_label: option.label, p_action: action, p_target: target,
  });
  if (error) return { error: error.code === "22023" ? error.message : "Could not update this catalog option." };
  refreshCatalog(slug);
  return { message: "Catalog option updated." };
}

export async function saveCatalogGroup(slug: string, group: string | null, version: string | null, info: Json): Promise<Result> {
  const house = await loadBusinessBySlug(slug);
  if (!house) return { error: "Workspace unavailable." };
  const db = await createServerSupabaseClient();
  const { data, error } = await db.rpc("operations_save_catalog_group", { p_house: house.id, p_id: group, p_version: version, p_info: info });
  if (error || !data) return { error: error?.code === "22023" ? error.message : "Could not save the product group." };
  refreshCatalog(slug);
  return { group: data, message: "Product group saved." };
}

export async function saveCatalogBulk(slug: string, changes: CatalogBulkRow[]): Promise<Result> {
  if (!Array.isArray(changes) || changes.length < 1 || changes.length > 100 || !changes.every((row) =>
    row && id.test(row.id) && id.test(row.group_id) && /^[0-9a-f]{32}$/.test(row.version)
    && typeof row.name === "string" && row.name.trim().length > 0)) {
    return { error: "Check the names and product groups, then save up to 100 changed rows." };
  }
  const house = await loadBusinessBySlug(slug);
  if (!house) return { error: "Workspace unavailable." };
  const db = await createServerSupabaseClient();
  const { data, error } = await db.rpc("operations_bulk_edit_catalog", { p_house: house.id, p_changes: changes });
  if (error?.code === "42501") return { error: "Inventory management access required." };
  if (error?.code === "23505") return { error: "Two variants have matching details or a SKU is already used. No rows were saved." };
  if (error) return { error: error.code === "22023" ? error.message : "Could not confirm the save. Reload to check what was saved." };
  const root = "/company/" + slug + "/operations";
  revalidatePath(root, "layout");
  revalidatePath("/hq-device/" + slug);
  return { message: data + (data === 1 ? " product saved." : " products saved.") };
}
