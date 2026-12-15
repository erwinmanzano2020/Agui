"use server";

import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { loadBusinessBySlug } from "@/lib/workspaces/server";

export type DeviceSetupState = { error?: string; success?: string; code?: string };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export async function saveDeviceSetup(slug: string, _state: DeviceSetupState, form: FormData): Promise<DeviceSetupState> {
  const house = await loadBusinessBySlug(slug);
  if (!house) return { error: "Workspace unavailable." };
  const db = await createServerSupabaseClient();
  const intent = form.get("intent");
  const target = String(form.get("target") ?? "");
  if (!uuid.test(target)) return { error: "Choose an available branch, device, or employee." };
  let code: string | undefined;
  let success: string;
  if (intent === "pair") {
    const label = String(form.get("label") ?? "").trim();
    if (!label || label.length > 80) return { error: "Enter the device name." };
    const result = await db.rpc("operations_create_hq_device", { p_house: house.id, p_branch: target, p_label: label });
    if (result.error || !result.data) return { error: "The owner could not create a pairing code for this branch." };
    code = result.data;
    success = "Pairing code ready. It expires in 15 minutes.";
  } else if (intent === "revoke") {
    const result = await db.rpc("operations_revoke_hq_device", { p_house: house.id, p_device: target });
    if (result.error || !result.data) return { error: "The owner could not revoke this device." };
    success = "Device access revoked.";
  } else if (intent === "tasks") {
    const pin = String(form.get("pin") ?? "").trim() || null;
    if (pin !== null && !/^[0-9]{6}$/.test(pin)) return { error: "Use a six-digit personal PIN." };
    const result = await db.rpc("operations_set_hq_operator_tasks_v3", {
      p_house: house.id, p_employee: target, p_pin: pin,
      p_send: form.has("send"), p_receive: form.has("receive"), p_process: form.has("process"),
      p_return: form.has("return"), p_check_return: form.has("check-return"), p_count: form.has("count"),
    });
    if (result.error?.code === "22023") return { error: result.error.message };
    if (result.error || !result.data) return { error: "The owner could not update this employee’s station permissions." };
    success = "Station permissions saved.";
  } else if (intent === "pin" || intent === "remove") {
    const pin = intent === "pin" ? String(form.get("pin") ?? "") : null;
    if (pin !== null && !/^[0-9]{6}$/.test(pin)) return { error: "Use a six-digit personal PIN." };
    const result = await db.rpc("operations_set_hq_dispatcher_pin", { p_house: house.id, p_employee: target, p_pin: pin });
    if (result.error || !result.data) return { error: "The owner could not update this employee’s release permission." };
    success = pin === null ? "Release permission removed." : "PIN saved. This staff member can release stock at their branch.";
  } else {
    return { error: "Choose a device or staff action." };
  }
  revalidatePath(`/company/${slug}/operations/hq-station/device`);
  return { success, code };
}
