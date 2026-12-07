"use server";

import { revalidatePath } from "next/cache";

import { createServerSupabaseClient } from "@/lib/supabase/server";

function readLimit(value: FormDataEntryValue | null) {
  if (typeof value !== "string" || !/^\d+$/.test(value)) return undefined;
  const limit = Number(value);
  return Number.isSafeInteger(limit) && limit <= 2_147_483_647 ? limit : undefined;
}

export async function updatePlanLimits(scope: string, form: FormData) {
  const target = String(form.get("target") ?? "").trim();
  const email = String(form.get("accountEmail") ?? "").trim();
  const rawLimit = form.get("limit");
  const limit = readLimit(rawLimit);
  const businesses = readLimit(form.get("businesses"));
  if (!["defaults", "branch", "business", "attribute"].includes(scope)) {
    return { ok: false as const, message: "Choose a valid plan action." };
  }
  if (scope === "defaults" && (!limit || businesses === undefined)) {
    return { ok: false as const, message: "Enter at least one branch and zero or more businesses." };
  }
  if (scope !== "defaults" && (!target || (scope === "attribute" && !email))) {
    return { ok: false as const, message: "Enter the workspace slug or verified account email shown in the form." };
  }
  if ((scope === "branch" || scope === "business") && rawLimit !== "" &&
      (limit === undefined || (scope === "branch" && limit === 0))) {
    return { ok: false as const, message: "Enter a valid limit or leave it blank to restore the default." };
  }

  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("manage_plan_limits", {
    p_scope: scope, p_target: target, p_limit: limit, p_businesses: businesses, p_account_email: email,
  });
  if (error?.code === "42501") return { ok: false as const, message: "Platform admin access is required." };
  if (error?.code === "PPL03" || error?.code === "PPL04") return { ok: false as const, message: error.message };
  if (error || !data) return { ok: false as const, message: "We couldn’t save the plan settings. Try again." };

  revalidatePath("/admin");
  revalidatePath("/company/[slug]/settings", "page");
  return { ok: true as const, data };
}
