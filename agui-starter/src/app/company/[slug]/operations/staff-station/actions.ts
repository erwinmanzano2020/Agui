"use server";

import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import { saveCatalogProduct } from "../catalog";
import type { Delivery, DeliveryLine, ReceivingDetails } from "../types";
import type { ReceivingField } from "../receiving-details";

const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export async function quickAddProduct(slug: string, request: string, data: FormData) {
  if (!uuidPattern.test(request)) return { error: "We could not open this product form. Try again." };
  return saveCatalogProduct(slug, request, {
    name: String(data.get("name") ?? ""),
    unit: String(data.get("unit") ?? ""),
  });
}

export async function receiveDelivery(
  slug: string,
  input: { branch: string; lines: DeliveryLine[]; request: string; details: ReceivingDetails },
): Promise<{ delivery: Delivery } | { error: string; retry: boolean; product?: string; field?: ReceivingField }> {
  if (![input.branch, input.request].every((id) => uuidPattern.test(id))) {
    return { error: "Check the branch, then try again.", retry: false };
  }

  const house = await loadBusinessBySlug(slug);
  if (!house) return { error: "We could not open this workspace. Try again.", retry: true };

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("operations_receive_documented_delivery", {
    p_house: house.id, p_branch: input.branch, p_request: input.request, p_lines: input.lines,
    p_details: input.details,
  });

  if (error?.code === "42501") return { error: "You no longer have access to receive stock at this branch.", retry: false };
  if (error?.code === "22023" && ["source", "supplier", "document", "reference_number", "notes"].includes(error.details)) {
    return { error: error.message, retry: false, field: error.details as ReceivingField };
  }
  if (error?.code === "22023") return {
    error: "Check the amounts and units. If the product setup changed, reload Receive stock.",
    retry: false,
    product: uuidPattern.test(error.details ?? "") ? error.details : undefined,
  };
  if (error?.code === "23505") return { error: "This delivery reference was already used. Check with your workspace owner before continuing.", retry: true };
  if (error || !data) return { error: "We could not confirm the delivery. Try saving again.", retry: true };

  revalidatePath(`/company/${slug}/operations/inventory`);
  revalidatePath(`/company/${slug}/operations/staff-station`);
  revalidatePath(`/company/${slug}/operations/hq-station/send`);
  return { delivery: data };
}
