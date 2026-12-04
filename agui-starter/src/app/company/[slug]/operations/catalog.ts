import "server-only";

import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import type { CatalogProduct } from "./types";

export type ProductError = { error: string; field?: "name" | "unit" | "sku" };

export async function saveCatalogProduct(
  slug: string, request: string, input: { name: string; unit: string; sku?: string },
): Promise<{ product: CatalogProduct } | ProductError> {
  const name = input.name.trim();
  const unit = input.unit.trim();
  const sku = input.sku?.trim() || null;

  if (!name || name.length > 120) return { field: "name", error: "Enter a product name up to 120 characters." };
  if (!unit || unit.length > 30) return { field: "unit", error: "Enter a unit up to 30 characters, like piece or pack." };
  if (sku && sku.length > 50) return { field: "sku", error: "Use up to 50 characters for the SKU." };

  const house = await loadBusinessBySlug(slug);
  if (!house) return { error: "We could not open this workspace. Try again." };

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("operations_add_product", {
    p_house: house.id, p_product: request, p_name: name, p_unit: unit, p_sku: sku,
  });

  if (error?.code === "42501") return { error: "Only the workspace owner or manager can add products." };
  if (error?.code === "23505" && sku) return { field: "sku", error: "This SKU is already used. Enter a different SKU or leave it blank." };
  if (error?.code === "22023") return { error: "We could not save these details. Check the product list before trying again." };
  if (error || !data) return { error: "We could not confirm the save. Try saving again." };

  const root = `/company/${slug}/operations`;
  revalidatePath(`${root}/inventory`);
  revalidatePath(`${root}/staff-station`);
  return { product: { id: data, name, unit, sku } };
}
