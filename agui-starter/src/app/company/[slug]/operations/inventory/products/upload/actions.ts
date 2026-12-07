"use server";

import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import { parseProductCsv } from "./product-csv";

const normalize = (value: string) => value.trim().toLowerCase();
const groupKey = (department: string, category: string, group: string) =>
  JSON.stringify([department, category, group].map(normalize));

export async function processProductCsv(slug: string, csv: string, save = false) {
  if (typeof csv !== "string") return { error: "Choose a CSV file." };
  let rows;
  try {
    rows = parseProductCsv(csv);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not read the CSV." };
  }
  const house = await loadBusinessBySlug(slug);
  if (!house) return { error: "Workspace unavailable." };
  const client = await createServerSupabaseClient();
  const [catalog, groups] = await Promise.all([
    client.rpc("operations_product_lifecycle", { p_house: house.id }),
    client.rpc("operations_get_catalog_groups", { p_house: house.id }),
  ]);
  if (catalog.error?.code === "42501" || groups.error?.code === "42501") {
    return { error: "Only owners and managers can upload products." };
  }
  if (!catalog.data || !groups.data || catalog.error || groups.error) {
    return { error: "Could not check the product catalog. Try again." };
  }
  const bySku = new Map(catalog.data.flatMap((product) =>
    product.sku ? [[normalize(product.sku), product] as const] : []
  ));
  const cardModes = new Map<string, string>(groups.data.map((group) => [
    groupKey(group.department, group.category, group.name), group.card_by,
  ]));
  const preview = rows.map((row) => {
    const { product } = row;
    const existing = bySku.get(normalize(product.sku));
    const group = groupKey(product.department, product.category, product.group);
    const mode = cardModes.get(group);
    let error = row.error;
    if (!error && existing && normalize(existing.base_unit) !== normalize(product.unit)) {
      error = `Existing stock unit is ${existing.base_unit}.`;
    }
    if (!error && !existing && mode && mode !== product.card_by) {
      error = `Use ${mode} for this product group's picker cards.`;
    }
    if (!error && !existing) cardModes.set(group, product.card_by);
    const status = error ?? (existing?.archived ? "Archived. Skip" : existing ? "Already exists. Skip" : "Ready to add");
    return { line: row.line, sku: product.sku, name: product.name, unit: product.unit, status, invalid: Boolean(error), add: !error && !existing };
  });
  if (!save || preview.some((row) => row.invalid)) return { preview };
  const { data, error } = await client.rpc("operations_bulk_add_products", { p_house: house.id, p_rows: rows });
  if (error?.code === "22023" || error?.code === "23505") return { preview, error: error.message };
  if (error || data == null) return { preview, error: "Could not confirm the upload. Preview the file and try again." };
  revalidatePath(`/company/${house.slug ?? slug}/operations`, "layout");
  return { added: data };
}
