"use server";

import { revalidatePath } from "next/cache";
import type { Json } from "@/lib/db.types";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { loadBusinessBySlug } from "@/lib/workspaces/server";

type Result = { message?: string; ok?: boolean };
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

export async function submitPhysicalCount(slug: string, branch: string, id: string, _state: Result, form: FormData): Promise<Result> {
  let lines: Json;
  try {
    lines = JSON.parse(String(form.get("lines") ?? ""));
  } catch {
    return { message: "Enter at least one quantity." };
  }
  if (!uuid.test(branch) || !uuid.test(id) || !Array.isArray(lines) || lines.length < 1 || lines.length > 500) {
    return { message: "Enter quantities for 1 to 500 products." };
  }

  const [client, house] = await Promise.all([createServerSupabaseClient(), loadBusinessBySlug(slug)]);
  if (!house) return { message: "Business unavailable." };
  const { error } = await client.rpc("operations_submit_physical_count_units", {
    p_house: house.id, p_branch: branch, p_count: id, p_lines: lines,
  });
  if (error) return { message: countError(error.code, "Couldn’t submit the count. Check the quantities and try again.") };
  revalidatePath(`/company/${slug}/operations/physical-count`);
  return { ok: true, message: "Count sent for review." };
}

export async function reviewPhysicalCount(slug: string, id: string, _state: Result, form: FormData): Promise<Result> {
  const decision = form.get("decision");
  const reason = String(form.get("reason") ?? "").trim();
  if (!uuid.test(id) || (decision !== "approve" && decision !== "reject")) return { message: "Choose a review action." };
  if (!reason || reason.length > 240) return { message: "Enter a reason of up to 240 characters." };
  const [client, house] = await Promise.all([createServerSupabaseClient(), loadBusinessBySlug(slug)]);
  if (!house) return { message: "Business unavailable." };
  const { error } = await client.rpc("operations_review_physical_count", {
    p_house: house.id, p_count: id, p_approve: decision === "approve", p_reason: reason,
  });
  if (error?.code === "OPC01") return { message: "Stock, units, or weight changed. Reject this count and submit a new one." };
  if (error) return { message: countError(error.code, "Couldn’t review the count. Refresh the page and try again.") };
  const root = `/company/${slug}/operations`;
  revalidatePath(`${root}/physical-count`);
  revalidatePath(`${root}/inventory`);
  return { ok: true, message: decision === "approve" ? "Count approved. Stock balance updated." : "Count rejected." };
}

function countError(code: string, fallback: string) {
  if (code === "OPC01") return "Stock or units changed, or an entered amount is invalid. Check the quantities and reload before counting again.";
  if (code === "42501") return "You don’t have permission for this count.";
  return fallback;
}
