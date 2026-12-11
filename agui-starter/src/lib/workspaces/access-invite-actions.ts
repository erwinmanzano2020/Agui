"use server";

import { createHash, randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";

import { createServerSupabaseClient } from "@/lib/supabase/server";

type InviteKind = "business_creator" | "workspace_admin";

async function inviteOrigin() {
  const configured = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_BASE_URL;
  if (configured) {
    const url = new URL(configured);
    if (url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) return url.origin;
    return null;
  }
  const host = (await headers()).get("host");
  return host && /^(?:localhost|127\.0\.0\.1)(?::[0-9]+)?$/.test(host) ? `http://${host}` : null;
}

async function inviteDelivery() {
  const origin = await inviteOrigin();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!origin || !url || !key) return null;
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return async (email: string, token: string) => {
    const welcome = new URL("/welcome", origin);
    welcome.searchParams.set("next", `/access-invite/${token}`);
    try {
      const { error } = await client.auth.signInWithOtp({
        email, options: { emailRedirectTo: welcome.toString() },
      });
      return !error;
    } catch {
      return false;
    }
  };
}

export async function sendAccessInvite(kind: InviteKind, houseId: string | undefined, emailInput: string) {
  const email = typeof emailInput === "string" ? emailInput.trim().toLowerCase() : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return { error: "Enter a valid email address." };
  const deliver = await inviteDelivery();
  if (!deliver) return { error: "Invitations are temporarily unavailable." };
  const token = randomBytes(32).toString("hex");
  const client = await createServerSupabaseClient();
  const { error } = await client.rpc("issue_access_invite", {
    p_kind: kind, p_email: email, p_hash: createHash("sha256").update(token).digest("hex"), p_house: houseId,
  });
  if (error?.code === "42501") return { error: "You don’t have permission to send this invite." };
  if (error) return { error: "We couldn’t create the invite. Try again." };

  if (!await deliver(email, token)) return { error: "We couldn’t send the email. Try again in a minute." };
  return { success: true };
}

export async function approveBusinessAccessRequest(requestId: string) {
  if (typeof requestId !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(requestId)) {
    return { error: "Choose a valid request." };
  }
  const deliver = await inviteDelivery();
  if (!deliver) return { error: "Invitations are temporarily unavailable." };

  const token = randomBytes(32).toString("hex");
  const hash = createHash("sha256").update(token).digest("hex");
  const client = await createServerSupabaseClient();
  const { data: email, error } = await client.rpc("start_business_access_invite", { p_request: requestId, p_hash: hash });
  if (error?.code === "42501") return { error: "You don’t have permission to approve this request." };
  if (error || !email) return { error: "This request is unavailable or its invitation is already being sent." };

  const sent = await deliver(email, token);
  const { error: finishError } = await client.rpc("finish_business_access_invite", {
    p_request: requestId, p_hash: hash, p_sent: sent,
  });
  if (!sent) return { error: "We couldn’t send the email. Try again in a minute." };
  if (finishError) return { error: "The email was sent, but the request status couldn’t be updated. Check before sending again." };
  revalidatePath("/admin/users");
  return { success: true };
}

export async function acceptAccessInvite(token: string) {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("accept_access_invite", { p_token: token });
  if (error?.code === "PIV02") return { error: "Your account needs an identity review. Contact Agui support." };
  if (error || !data) return { error: "This invite is unavailable. Sign in with the invited email or ask for a new invite." };
  return { nextPath: data.nextPath };
}
