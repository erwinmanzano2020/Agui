"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { loadBusinessBySlug } from "@/lib/workspaces/server";

type State = { error?: string };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export async function recordReturn(slug: string, release: string, request: string, _state: State, form: FormData): Promise<State> {
  if (!uuid.test(release) || !uuid.test(request)) return { error: "Open the original release and try again." };
  const reason = String(form.get("reason") ?? "").trim();
  if (!reason || reason.length > 240) return { error: "Enter the reason for the return." };
  if (form.get("received") !== "yes") return { error: "Confirm the stock has already arrived." };

  const amounts = new Map<string, { product: string; restocked: string; held: string }>();
  let invalidQuantity = false;
  form.forEach((value, field) => {
    const match = /^(restocked|held):(.+)$/.exec(field);
    if (!match || typeof value !== "string" || !value.trim()) return;
    const [, kind, product] = match;
    if (!uuid.test(product) || !/^\d{1,7}(?:\.\d{1,3})?$/.test(value.trim())) {
      invalidQuantity = true;
      return;
    }
    const line = amounts.get(product) ?? { product, restocked: "0", held: "0" };
    if (kind === "restocked") line.restocked = value.trim();
    else line.held = value.trim();
    amounts.set(product, line);
  });
  if (invalidQuantity) return { error: "Check the quantities. Use up to three decimal places." };
  const lines = [...amounts.values()].filter((line) => Number(line.restocked) + Number(line.held) > 0);
  if (!lines.length || lines.length > 50) return { error: "Enter a returned quantity for at least one product." };

  const [client, house] = await Promise.all([createServerSupabaseClient(), loadBusinessBySlug(slug)]);
  if (!house) return { error: "Workspace unavailable." };
  const { data, error } = await client.rpc("operations_record_hq_return", {
    p_house: house.id, p_release: release, p_request: request, p_reason: reason, p_lines: lines,
  });
  if (error?.code === "42501") return { error: "This release is unavailable to your account." };
  if (error?.code === "23514" || error?.code === "22023") return { error: error.message };
  if (error || !data) return { error: "Could not confirm the return. Check Movement History before starting another return." };
  const root = `/company/${slug}/operations`;
  revalidatePath(root, "layout");
  redirect(`${root}/inventory?kind=return&q=${data.slice(0, 8)}#movement-history`);
}
