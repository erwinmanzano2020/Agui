"use server";

import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { loadBusinessBySlug } from "@/lib/workspaces/server";

type State = { error?: string; message?: string; savedAt?: string };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const day = /^\d{4}-\d{2}-\d{2}$/;
const amount = /^\d{1,9}(?:\.\d{1,3})?$/;

export async function loadPlanningUsage(slug: string, branch: string, date: string) {
  if (!uuid.test(branch) || !day.test(date)) return null;
  const house = await loadBusinessBySlug(slug);
  if (!house) return null;
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("operations_planning_usage_day", {
    p_house: house.id, p_branch: branch, p_day: date,
  });
  if (error) throw new Error("Could not load daily usage.");
  return data;
}

export async function loadPlanningReceipts(slug: string, branch: string, supply: string, delivery: string | null) {
  if (![branch, supply].every((id) => uuid.test(id)) || (delivery && !uuid.test(delivery))) return null;
  const house = await loadBusinessBySlug(slug);
  if (!house) return null;
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("operations_planning_receipts", {
    p_house: house.id, p_branch: branch, p_supply: supply, p_delivery: delivery,
  });
  if (error) throw new Error("Could not load posted receipts.");
  return data;
}

export async function savePlanningInput(slug: string, branch: string, product: string, _state: State, form: FormData): Promise<State> {
  if (!uuid.test(branch)) return { error: "Choose a branch." };
  const house = await loadBusinessBySlug(slug);
  if (!house) return { error: "Workspace unavailable." };
  const client = await createServerSupabaseClient();
  const intent = form.get("intent");
  const args = { p_house: house.id, p_branch: branch };
  const request = String(form.get("request") ?? "");
  const date = String(form.get("day") ?? "");
  const quantity = String(form.get("quantity") ?? "").trim();
  let result;
  let message: string;

  switch (intent) {
    case "source": {
      const source = form.get("source");
      if (source !== "dispatch" && source !== "recorded") return { error: "Choose a forecast source." };
      result = await client.rpc("operations_set_planning_source", { ...args, p_source: source });
      message = "Forecast source saved.";
      break;
    }
    case "usage_batch": {
      const lines: { product: string; quantity: number }[] = [];
      let invalid = false;
      form.forEach((value, field) => {
        if (!field.startsWith("used:") || typeof value !== "string" || !value.trim()) return;
        const id = field.slice(5);
        if (!uuid.test(id) || !amount.test(value.trim())) invalid = true;
        else lines.push({ product: id, quantity: Number(value) });
      });
      if (invalid || !day.test(date) || lines.length < 1 || lines.length > 100) {
        return { error: "Choose a date and enter valid quantities for 1 to 100 products." };
      }
      result = await client.rpc("operations_record_planning_usage_batch", { ...args, p_day: date, p_lines: lines });
      message = "Daily usage saved.";
      break;
    }
    case "close":
      if (!uuid.test(request)) return { error: "Choose a confirmation." };
      result = await client.rpc("operations_close_planning_supply", { ...args, p_request: request });
      message = "Confirmation cancelled.";
      break;
    case "reschedule":
      if (!uuid.test(request) || !day.test(date)) return { error: "Choose a new confirmed date." };
      result = await client.rpc("operations_reschedule_planning_supply", { ...args, p_supply: request, p_day: date });
      message = "Confirmation rescheduled.";
      break;
    case "match": {
      const receipt = String(form.get("receipt") ?? "");
      if (![request, receipt].every((id) => uuid.test(id)) || !amount.test(quantity) || Number(quantity) <= 0) {
        return { error: "Choose a receipt and enter the quantity to match." };
      }
      result = await client.rpc("operations_match_planning_receipt", {
        ...args, p_supply: request, p_receipt: receipt, p_quantity: Number(quantity),
      });
      message = "Receipt matched.";
      break;
    }
    case "usage":
      if (!uuid.test(product) || !day.test(date) || !amount.test(quantity)) return { error: "Enter a valid date and quantity." };
      result = await client.rpc("operations_record_planning_usage", {
        ...args, p_product: product, p_day: date, p_quantity: Number(quantity),
      });
      message = "Daily usage saved.";
      break;
    case "confirm": {
      const kind = form.get("kind");
      const batch = String(form.get("batch") ?? "");
      const reference = String(form.get("reference") ?? "").trim();
      if (!uuid.test(product) || !day.test(date) || !amount.test(quantity) || !uuid.test(request)
        || (kind !== "delivery" && kind !== "batch") || (kind === "batch" && !uuid.test(batch))) {
        return { error: "Choose a delivery or an open batch with a valid date and quantity." };
      }
      result = await client.rpc("operations_confirm_planning_supply", {
        ...args, p_product: product, p_day: date, p_quantity: Number(quantity),
        p_kind: kind, p_batch: kind === "batch" ? batch : null, p_request: request, p_reference: reference,
      });
      message = "Supply confirmed.";
      break;
    }
    default:
      return { error: "Choose a planning action." };
  }

  if (result.error?.code === "42501") return { error: "This branch or item is unavailable to your account." };
  if (result.error?.code === "23505") return { error: "This confirmation or receipt match already exists. Refresh and review the current entries." };
  if (result.error && ["22023", "23514", "22008"].includes(result.error.code)) return { error: result.error.message };
  if (result.error || !result.data) return { error: "Could not save. Refresh the planning view and check the entry." };
  revalidatePath(`/company/${slug}/operations/stock-planning`);
  return { message, savedAt: new Date().toISOString() };
}

export async function savePlanningGroup(slug: string, group: string, _state: State, form: FormData): Promise<State> {
  const breakdown = String(form.get("breakdown"));
  const basis = String(form.get("basis"));
  const substitution = String(form.get("substitution"));
  const lead = String(form.get("restockDays") ?? "");
  const buffer = String(form.get("bufferDays") ?? "");
  if (!uuid.test(group) || !["brand", "form", "variant"].includes(breakdown)
    || !["auto", "count", "kg"].includes(basis) || !["item", "card", "group"].includes(substitution)
    || (lead && (!/^\d+$/.test(lead) || Number(lead) < 1 || Number(lead) > 90))
    || !/^\d+$/.test(buffer) || Number(buffer) > 30) return { error: "Check the stock summary settings." };
  const house = await loadBusinessBySlug(slug);
  if (!house) return { error: "Workspace unavailable." };
  const client = await createServerSupabaseClient();
  const { error } = await client.rpc("operations_save_inventory_planning_group", {
    p_house: house.id, p_group: group, p_breakdown: breakdown, p_basis: basis,
    p_substitutes: substitution === "group", p_card_substitutes: substitution === "card",
    p_restock_days: lead ? Number(lead) : null, p_buffer_days: Number(buffer),
  });
  if (error) return { error: "Could not save this product group." };
  revalidatePath(`/company/${slug}/operations/stock-planning`);
  return { message: "Stock summary saved." };
}

export async function saveProcessingSchedule(slug: string, branch: string, product: string, _state: State, form: FormData): Promise<State> {
  const id = String(form.get("request") ?? "");
  const template = String(form.get("template") ?? "");
  const start = String(form.get("start") ?? "");
  const ready = String(form.get("ready") ?? "");
  const quantity = String(form.get("quantity") ?? "");
  const cancel = form.get("intent") === "cancel";
  if (![branch, id].every((value) => uuid.test(value)) || (!cancel
    && (![product, template].every((value) => uuid.test(value)) || !day.test(start) || !day.test(ready)
      || !amount.test(quantity) || Number(quantity) <= 0))) return { error: "Check the batch details." };
  const house = await loadBusinessBySlug(slug);
  if (!house) return { error: "Workspace unavailable." };
  const db = await createServerSupabaseClient();
  const { error } = cancel
    ? await db.rpc("operations_cancel_scheduled_processing", { p_house: house.id, p_branch: branch, p_id: id })
    : await db.rpc("operations_schedule_processing", { p_house: house.id, p_branch: branch, p_id: id,
      p_template: template, p_product: product, p_start: start, p_ready: ready, p_quantity: Number(quantity) });
  if (error) return { error: error.code === "22023" ? error.message : "Could not save the batch schedule." };
  const root = `/company/${slug}/operations`;
  revalidatePath(`${root}/stock-planning`);
  revalidatePath(`${root}/hq-station/processing`);
  return { message: cancel ? "Scheduled batch cancelled." : "Batch scheduled." };
}
