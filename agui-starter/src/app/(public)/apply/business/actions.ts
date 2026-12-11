"use server";

import { createServerSupabaseClient } from "@/lib/supabase/server";

type Result = { ok: true } | { ok: false; message: string; email: string; business: string };

export async function requestBusinessAccess(_previous: Result | null, form: FormData): Promise<Result> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const business = String(form.get("business") ?? "").trim();
  if (business.length < 2 || business.length > 120 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, message: "Enter a business name and a valid email address.", email, business };
  }

  const client = await createServerSupabaseClient();
  const { error } = await client.rpc("request_business_access", { p_business: business, p_email: email });
  return error
    ? { ok: false, message: "We couldn’t save your request. Try again in a moment.", email, business }
    : { ok: true };
}
