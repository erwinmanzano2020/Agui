"use server";

import { revalidatePath } from "next/cache";
import type { CatalogBulkRow } from "@/lib/db.types";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import { catalogOptionKinds } from "./catalog-options";

type Result = { error?: string; message?: string };
const id = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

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
  revalidatePath("/company/" + slug + "/operations/inventory/products/options");
  return { message: data ? "Option saved." : "That option already exists." };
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
