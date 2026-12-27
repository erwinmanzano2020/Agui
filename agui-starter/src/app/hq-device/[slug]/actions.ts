"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { ReleaseOutcome, ReleaseRequest } from "@/app/company/[slug]/operations/hq-station/send/actions";
import type { DeliveryLine, ReceivingDetails } from "@/app/company/[slug]/operations/types";
import type { Database } from "@/lib/db.types";
import { emptyPickerLayout } from "@/lib/operations-picker-layout.types";
import type { WorkRequest } from "@/lib/operations-processing.types";

const slugPattern = /^[a-z0-9-]+$/;
const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const cookieName = "agui-hq-device";
const deviceMessages = {
  device: "This device needs to be paired again.",
  forbidden: "This staff member does not have permission for this task at the paired branch.",
  locked: "Too many wrong PIN attempts. Wait five minutes or contact the workspace owner.",
  pin: "Incorrect PIN. Try again.",
};

function refreshStation(slug: string) {
  const operations = `/company/${slug}/operations`;
  revalidatePath(`/hq-device/${slug}`);
  revalidatePath(`${operations}/inventory`);
  revalidatePath(`${operations}/hq-station/send`);
  revalidatePath(`${operations}/hq-station/processing`);
  revalidatePath(`${operations}/staff-station`);
}

export async function loadPairedDevice(slug: string) {
  if (!slugPattern.test(slug)) return null;
  const session = (await cookies()).get(cookieName)?.value;
  if (!session) return null;
  const db = await createServerSupabaseClient();
  const args = { p_slug: slug, p_session: session };
  const [{ data, error }, { data: tasks, error: taskError }, { data: returns, error: returnError }, { data: layout, error: layoutError }, weights] = await Promise.all([
    db.rpc("operations_get_hq_device", args), db.rpc("operations_get_paired_tasks", args),
    db.rpc("operations_paired_returns", args), db.rpc("operations_get_paired_picker_layout", args),
    db.rpc("operations_paired_box_weights", args),
  ]);
  if (error) throw new Error("Could not load Inventory Control Center.");
  // The existing Send station can load while the additive migration is rolling out.
  if (taskError && taskError.code !== "PGRST202") throw new Error("Could not load station tasks.");
  if (returnError && returnError.code !== "PGRST202") throw new Error("Could not load stock returns.");
  if (layoutError && layoutError.code !== "PGRST202") throw new Error("Could not load the picker layout.");
  if (weights.error) throw new Error("Could not load station box weight settings.");
  if (!data) return null;
  const products = data.products.map((product) => ({ ...product, boxWeight: weights.data?.[product.id] }));
  if (tasks?.receiving) tasks.receiving.products = tasks.receiving.products.map((product) => ({ ...product, boxWeight: weights.data?.[product.id] }));
  return { ...data, products, tasks, returns, layout: layout ?? emptyPickerLayout };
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
  const { data, error } = await db.rpc("operations_hq_device_release_receipt", {
    p_slug: slug, p_session: session, p_dispatcher: dispatcher, p_pin: pin,
    p_destination: request.destination, p_request: request.id, p_lines: request.lines, p_handoff: request.handoff,
  });
  if (error && ["22023", "23514", "42501"].includes(error.code)) {
    return { error: error.message, retry: false, product: idPattern.test(error.details ?? "") ? error.details : undefined };
  }
  if (error?.code === "23505") return { error: "This reference is linked to another dispatch. Ask the owner to check Release history.", retry: true };
  if (error || !data) return { error: "Could not confirm the release. Try again with the same dispatch.", retry: true };
  if (data.status === "released") {
    refreshStation(slug);
    return data;
  }
  return { error: deviceMessages[data.status], retry: false };
}

export async function confirmDeviceReceipt(slug: string, employee: string, pin: string,
  request: { request: string; lines: DeliveryLine[]; details: ReceivingDetails }) {
  const session = (await cookies()).get(cookieName)?.value;
  if (!session || !slugPattern.test(slug)) return { error: deviceMessages.device, retry: false };
  if (![employee, request.request].every((id) => idPattern.test(id)) || !/^[0-9]{6}$/.test(pin)) {
    return { error: "Choose the receiver and enter their six-digit PIN.", retry: false };
  }
  const db = await createServerSupabaseClient();
  const { data, error } = await db.rpc("operations_hq_device_receive", {
    p_slug: slug, p_session: session, p_employee: employee, p_pin: pin,
    p_request: request.request, p_lines: request.lines, p_details: request.details,
  });
  if (error && ["22023", "23514", "42501"].includes(error.code)) return {
    error: error.message, retry: false, product: idPattern.test(error.details ?? "") ? error.details : undefined,
  };
  if (error || !data) return { error: "Could not confirm the delivery. Try again with the same delivery.", retry: true };
  if (data.status !== "received") return { error: deviceMessages[data.status], retry: false };
  refreshStation(slug);
  return { delivery: { id: data.id, product_count: data.product_count } };
}

export async function confirmDeviceWork(slug: string, employee: string, pin: string, request: WorkRequest) {
  const session = (await cookies()).get(cookieName)?.value;
  if (!session || !slugPattern.test(slug)) return { error: deviceMessages.device };
  if (![employee, request.p_request, request.p_work, request.p_branch].every((id) => idPattern.test(id))
    || !/^[0-9]{6}$/.test(pin)) return { error: "Choose who is recording this batch and enter their six-digit PIN." };
  const db = await createServerSupabaseClient();
  const { data, error } = await db.rpc("operations_hq_device_process", {
    p_slug: slug, p_session: session, p_employee: employee, p_pin: pin, p_work: request,
  });
  if (error?.code === "40001") return { error: error.message, stale: true };
  if (error && ["22023", "23514", "23505", "42501"].includes(error.code)) return { error: error.message };
  if (error || !data) return { error: "Could not confirm the save. Try again with the same batch." };
  if (data.status !== "saved") return { error: deviceMessages[data.status] };
  refreshStation(slug);
  return { revision: data.revision };
}

export async function findDeviceReleases(slug: string, query: string, release: string | null = null) {
  const session = (await cookies()).get(cookieName)?.value;
  if (!session || !slugPattern.test(slug) || (release && !idPattern.test(release))) return null;
  const db = await createServerSupabaseClient();
  const { data, error } = await db.rpc("operations_paired_find_releases", {
    p_slug: slug, p_session: session, p_query: query.trim().slice(0, 80), p_release: release,
  });
  if (error) throw new Error("Could not find stock releases.");
  return data;
}

type ReturnRequest = { id: string; reason: string } & (
  | { kind: "return"; release: string; lines: {
    product: string; restocked: number; held: number; restocked_weight_g?: number; held_weight_g?: number;
  }[] }
  | { kind: "checking"; receipt: string; product: string; restocked: number; writtenOff: number }
);

export async function saveDeviceReturn(slug: string, employee: string, pin: string, request: ReturnRequest) {
  const session = (await cookies()).get(cookieName)?.value;
  if (!session || !slugPattern.test(slug)) return { error: deviceMessages.device };
  const references = request.kind === "return" ? [request.release] : [request.receipt, request.product];
  const reason = request.reason.trim();
  if (![employee, request.id, ...references].every((id) => idPattern.test(id))
    || !/^[0-9]{6}$/.test(pin) || !reason || reason.length > 240) return { error: "Check the staff member, PIN, and reason." };

  const db = await createServerSupabaseClient();
  const args = { p_slug: slug, p_session: session, p_employee: employee, p_pin: pin, p_request: request.id, p_reason: reason };
  const { data, error } = request.kind === "return"
    ? await db.rpc("operations_paired_record_return", { ...args, p_release: request.release, p_lines: request.lines })
    : await db.rpc("operations_paired_decide_return", {
      ...args, p_return: request.receipt, p_product: request.product, p_restocked: request.restocked, p_written_off: request.writtenOff,
    });
  if (error?.code === "23505") return { error: "This reference is already in use. Check Movement History before starting again." };
  if (error && ["22023", "23514", "42501"].includes(error.code)) return { error: error.message };
  if (error || !data) return { error: "Could not confirm the save. Try again here using the same details.", uncertain: true };
  if (data.status !== "saved") return { error: deviceMessages[data.status] };
  refreshStation(slug);
  return { id: data.id };
}

export async function loadDeviceStock(slug: string) {
  if (!slugPattern.test(slug)) return null;
  const session = (await cookies()).get(cookieName)?.value;
  if (!session) return null;
  const db = await createServerSupabaseClient();
  const scope = { p_slug: slug, p_session: session };
  const [{ data, error }, forecast, weights] = await Promise.all([
    db.rpc("operations_get_hq_device", scope),
    db.rpc("operations_paired_stock_forecast", scope), db.rpc("operations_paired_box_weights", scope),
  ]);
  if (error) throw new Error("Could not load stock.");
  const branch = data?.branches[0];
  if (!data || !branch) return null;
  if (weights.error) throw new Error("Could not load stock weights.");
  const products = data.products.map((product) => ({ ...product, boxWeight: weights.data?.[product.id] }));
  return { branch: branch.name, branchId: branch.id, products, balances: data.balances, forecast: forecast.data, checkedAt: new Date().toISOString() };
}

export async function loadDeviceStockItem(slug: string, product: string) {
  if (!slugPattern.test(slug) || !idPattern.test(product)) return null;
  const session = (await cookies()).get(cookieName)?.value;
  if (!session) return null;
  const db = await createServerSupabaseClient();
  const { data, error } = await db.rpc("operations_paired_stock_item", { p_slug: slug, p_session: session, p_product: product });
  if (error) throw new Error("Could not load stock details.");
  return data;
}

export async function loadDeviceCount(slug: string, product: string) {
  if (!slugPattern.test(slug) || !idPattern.test(product)) return null;
  const session = (await cookies()).get(cookieName)?.value;
  if (!session) return null;
  const db = await createServerSupabaseClient();
  const { data, error } = await db.rpc("operations_paired_count_item", {
    p_slug: slug, p_session: session, p_product: product,
  });
  if (error) throw new Error("Could not open this count.");
  return data;
}

type CountDraft = Pick<Database["public"]["Functions"]["operations_paired_submit_count"]["Args"],
  "p_count" | "p_product" | "p_unit" | "p_expected" | "p_entries">;

export async function submitDeviceCount(slug: string, employee: string, pin: string,
  draft: CountDraft): Promise<{ saved: true } | { error: string }> {
  const session = (await cookies()).get(cookieName)?.value;
  if (!session || !slugPattern.test(slug)) return { error: deviceMessages.device };
  if (![employee, draft.p_count, draft.p_product].every((id) => idPattern.test(id)) || !/^[0-9]{6}$/.test(pin)) {
    return { error: "Choose who counted the stock and enter their six-digit PIN." };
  }
  const db = await createServerSupabaseClient();
  const { data, error } = await db.rpc("operations_paired_submit_count", {
    p_slug: slug, p_session: session, p_employee: employee, p_pin: pin,
    p_count: draft.p_count, p_product: draft.p_product, p_unit: draft.p_unit, p_expected: draft.p_expected, p_entries: draft.p_entries,
  });
  if (error?.code === "OPC01") return { error: "Stock, units, or weight changed. Close and open the count again." };
  if (error?.code === "42501") return { error: "This item is unavailable for counting at this branch." };
  if (error?.code === "22023" || error?.code === "23514") return { error: "Check the entered quantities, counting units, and net kg." };
  if (error?.code === "23505") return { error: "This count reference was already used. Ask your manager to check the pending counts." };
  if (error || !data) return { error: "Could not confirm the count. Try again with the same count." };
  if (data.status !== "saved") return { error: deviceMessages[data.status] };
  revalidatePath("/company/" + slug + "/operations/physical-count");
  return { saved: true };
}

export async function loadDeviceLastReceipt(slug: string) {
  const session = (await cookies()).get(cookieName)?.value;
  if (!session || !slugPattern.test(slug)) return { status: "device" } as const;
  const db = await createServerSupabaseClient();
  const { data, error } = await db.rpc("operations_paired_last_release_receipt", { p_slug: slug, p_session: session });
  if (error || !data) throw new Error("Could not load the last receipt.");
  return data;
}
