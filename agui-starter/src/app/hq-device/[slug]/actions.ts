"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { ReleaseOutcome, ReleaseRequest } from "@/app/company/[slug]/operations/hq-station/send/actions";

const slugPattern = /^[a-z0-9-]+$/;
const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const cookieName = "agui-hq-device";

export async function loadPairedDevice(slug: string) {
  if (!slugPattern.test(slug)) return null;
  const session = (await cookies()).get(cookieName)?.value;
  if (!session) return null;
  const db = await createServerSupabaseClient();
  const { data, error } = await db.rpc("operations_get_hq_device", { p_slug: slug, p_session: session });
  if (error) throw new Error("Could not load HQ Station.");
  return data;
}

export async function pairHqDevice(slug: string, _state: { error?: string }, form: FormData): Promise<{ error?: string }> {
  const code = String(form.get("code") ?? "").trim().toLowerCase();
  if (!slugPattern.test(slug) || !/^[a-f0-9]{32}$/.test(code)) return { error: "Enter the pairing code from the workspace owner." };
  const db = await createServerSupabaseClient();
  const { data, error } = await db.rpc("operations_pair_hq_device", { p_slug: slug, p_code: code });
  if (error || !data) return { error: "Pairing did not work. Ask the owner for a new code." };
  (await cookies()).set(cookieName, data, {
    httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production",
    maxAge: 30 * 24 * 60 * 60, path: `/hq-device/${slug}`,
  });
  redirect(`/hq-device/${slug}`);
}

export async function confirmDeviceRelease(slug: string, dispatcher: string, pin: string, request: ReleaseRequest): Promise<ReleaseOutcome> {
  const session = (await cookies()).get(cookieName)?.value;
  if (!session || !slugPattern.test(slug)) return { error: "This device needs to be paired again.", retry: false };
  if (![dispatcher, request.id, request.destination].every((id) => idPattern.test(id)) || !/^[0-9]{6}$/.test(pin)) {
    return { error: "Check the dispatcher, destination, and six-digit PIN.", retry: false };
  }
  const db = await createServerSupabaseClient();
  const { data, error } = await db.rpc("operations_hq_device_release", {
    p_slug: slug, p_session: session, p_dispatcher: dispatcher, p_pin: pin,
    p_destination: request.destination, p_request: request.id, p_lines: request.lines, p_handoff: request.handoff,
  });
  if (error && ["22023", "23514", "42501"].includes(error.code)) {
    return { error: error.message, retry: false, product: idPattern.test(error.details ?? "") ? error.details : undefined };
  }
  if (error?.code === "23505") return { error: "This reference is linked to another dispatch. Ask the owner to check Release history.", retry: true };
  if (error || !data) return { error: "Could not confirm the release. Try again with the same dispatch.", retry: true };
  if (data.status === "released") {
    revalidatePath(`/hq-device/${slug}`);
    revalidatePath(`/company/${slug}/operations/hq-station/send`);
    revalidatePath(`/company/${slug}/operations/inventory`);
    return { id: data.id };
  }
  const messages = {
    device: "This device needs to be paired again.",
    forbidden: "This staff member does not have permission to release stock at this branch.",
    locked: "Too many wrong PIN attempts. Wait five minutes or contact the workspace owner.",
    pin: "Incorrect PIN. Try again.",
  };
  return { error: messages[data.status], retry: false };
}
