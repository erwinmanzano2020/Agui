"use server";

import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import type { DeliveryLine } from "../../types";
import type { Database } from "@/lib/db.types";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export type HQHandoff = Database["public"]["Functions"]["operations_release_hq_stock_with_handoff"]["Args"]["p_handoff"];
export type ReleaseRequest = { id: string; branch: string; destination: string; lines: DeliveryLine[]; handoff: HQHandoff };
export type ReleaseReceipt = { id: string; released_at: string; destination: string };
export type ReleaseOutcome = ReleaseReceipt | { error: string; retry: boolean; product?: string };

export async function addDestination(slug: string, input: string): Promise<{ id: string; name: string } | { error: string }> {
  const name = input.trim();
  if (!name || name.length > 120) return { error: "Enter a destination name." };
  const house = await loadBusinessBySlug(slug);
  if (!house) return { error: "Workspace unavailable." };
  const db = await createServerSupabaseClient();
  const { data, error } = await db.rpc("operations_add_hq_destination", { p_house: house.id, p_name: name });
  if (error?.code === "23505") return { error: "That destination already exists. Choose it from the list." };
  if (error?.code === "42501") return { error: "Only owners and managers can add destinations." };
  if (error || !data) return { error: "We could not add this destination. Try again." };
  revalidatePath(`/company/${slug}/operations/hq-station/send`);
  return { id: data, name };
}

export async function releaseStock(slug: string, request: ReleaseRequest
): Promise<ReleaseOutcome> {
  if (![request.id, request.branch, request.destination].every((id) => uuid.test(id))) {
    return { error: "Choose the source branch and destination.", retry: false };
  }
  const house = await loadBusinessBySlug(slug);
  if (!house) return { error: "Workspace unavailable. Try again.", retry: true };
  const db = await createServerSupabaseClient();
  const { data, error } = await db.rpc("operations_release_hq_stock_receipt", {
    p_house: house.id, p_branch: request.branch, p_destination: request.destination, p_request: request.id, p_lines: request.lines,
    p_handoff: request.handoff,
  });
  if (error?.code === "23514" || error?.code === "22023" || error?.code === "42501") {
    return { error: error.message, retry: false, product: uuid.test(error.details ?? "") ? error.details : undefined };
  }
  if (error?.code === "23505") return { error: "This release reference is already used. Check Release history before trying again.", retry: true };
  if (error || !data) return { error: "Could not confirm the release. Try saving again.", retry: true };
  const root = `/company/${slug}/operations`;
  revalidatePath(`${root}/inventory`);
  revalidatePath(`${root}/hq-station/send`);
  return data;
}

export async function loadSavedReleaseReceipt(slug: string, releaseId: string) {
  if (!uuid.test(releaseId)) return null;
  const house = await loadBusinessBySlug(slug);
  if (!house) return null;
  const db = await createServerSupabaseClient();
  const { data, error } = await db.rpc("operations_saved_release_receipt", { p_house: house.id, p_release: releaseId });
  if (error) throw new Error("Could not load this receipt.");
  return data;
}
