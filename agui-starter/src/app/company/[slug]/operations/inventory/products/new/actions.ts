"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import { cardModes, resolveCountingUnits, suggestedVariantName, type CountingUnitDraft } from "../../../catalog-guide";
import type { CardMode } from "../../../types";

export type ProductFormState = { error?: string };

function refreshCatalog(slug: string) {
  revalidatePath("/hq-device/" + slug);
  const root = `/company/${slug}/operations`;
  for (const path of ["inventory", "inventory/products", "inventory/products/new", "inventory/picker-settings", "staff-station", "hq-station/send", "hq-station/processing", "stock-planning"]) {
    revalidatePath(`${root}/${path}`);
  }
}

export async function saveProduct(
  slug: string, productId: string, version: string | null, _previous: ProductFormState, form: FormData,
): Promise<ProductFormState> {
  const fields = ["group_id","department","category","group","card_by","brand","product_line","form","pack_format","pack_size","pack_unit","unit","sku","tile_label","tile_color"] as const;
  const info = Object.fromEntries(fields.map((field) => [field, String(form.get(field) ?? "").trim()])) as Record<typeof fields[number], string>;
  const groupName = String(form.get("group_name") ?? info.group).trim();
  const override = String(form.get("name") ?? "").trim();
  const name = override || suggestedVariantName(groupName, info);
  if (!name || !info.unit || (!info.group_id && (!info.category || !info.group))) {
    return { error: "Enter a category, product group and stock unit." };
  }
  if (name.length > 120) return { error: "Use a display name of 120 characters or fewer." };

  const whole = form.get("stock_whole") === "on";
  let rows: CountingUnitDraft[];
  try {
    const input: unknown = JSON.parse(String(form.get("unit_rows") ?? "[]"));
    if (!Array.isArray(input) || input.length > 8 || !input.every((row) => row &&
      typeof row.id === "string" && typeof row.label === "string" && typeof row.amount === "string" &&
      typeof row.of === "string" && typeof row.whole === "boolean" &&
      (row.sku === undefined || typeof row.sku === "string") &&
      (row.barcode === undefined || typeof row.barcode === "string"))) {
      return { error: "Check the counting units." };
    }
    rows = input;
  } catch {
    return { error: "Check the counting units." };
  }
  const resolved = resolveCountingUnits(info.unit, whole, rows);
  if (resolved.error) return { error: resolved.error };

  const house = await loadBusinessBySlug(slug);
  if (!house) return { error: "Workspace unavailable." };
  const supabase = await createServerSupabaseClient();
  const unitCodes = [
    { unit: info.unit, sku: String(form.get("base_unit_sku") ?? "").trim(), barcode: String(form.get("base_unit_barcode") ?? "").trim() },
    ...rows.map((row) => ({ unit: row.label.trim(), sku: row.sku?.trim() ?? "", barcode: row.barcode?.trim() ?? "" })),
  ].filter((row) => row.sku || row.barcode);
  const args = {
    p_house: house.id,
    p_info: { ...info, name, auto_display_name: !override, unit_codes: unitCodes, supply_method: String(form.get("supply_method") ?? "") },
    p_whole: whole, p_units: resolved.units,
  };
  const links: Record<string, "material" | "output"> = {};
  form.forEach((value, key) => {
    if (key.startsWith("template:") && (value === "material" || value === "output")) {
      links[key.slice("template:".length)] = value;
    }
  });
  const { data, error } = await supabase.rpc("operations_save_catalog_with_templates", {
    ...args, p_product: productId, p_version: version, p_links: links,
  });
  if (error?.code === "42501") return { error: "Only workspace owners and managers can manage products." };
  if (error?.code === "22023") return { error: error.message };
  if (error?.code === "23505") {
    if (error.message.includes("operations_catalog_unit_barcode")) return { error: "That barcode is already assigned to a counting unit." };
    if (error.message.includes("operations_catalog_unit_sku")) return { error: "That counting-unit SKU is already used." };
    return { error: error.message.includes("SKU") ? "That SKU is already used." : "That variant is already in this product group." };
  }
  if (error || !data) return { error: "Could not confirm the product save. Try again." };
  refreshCatalog(slug);
  if (!version && form.get("after_save") === "another_variant") {
    redirect(`/company/${slug}/operations/inventory/products/new?copy=${data}&focus=variant`);
  }
  if (version) {
    revalidatePath(`/company/${slug}/operations/inventory/products/${productId}/edit`);
    redirect(`/company/${slug}/operations/inventory/products?saved=1`);
  }
  redirect(`/company/${slug}/operations/inventory/products?saved=${data}#product-${data}`);
}

export async function updateProductGroup(slug: string, groupId: string, mode: CardMode): Promise<ProductFormState> {
  if (!cardModes.some((item) => item.value === mode)) return { error: "Choose a card setting." };
  const house = await loadBusinessBySlug(slug);
  if (!house) return { error: "Workspace unavailable." };
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.rpc("operations_update_catalog_group", {
    p_house: house.id, p_group: groupId, p_card_by: mode,
  });
  if (error) return { error: "Could not save this group's card setting." };
  refreshCatalog(slug);
  return {};
}
