"use client";

import { useActionState } from "react";
import type { PlanningGroup } from "@/lib/db.types";
import { stationControl, stationPrimary } from "../station-controls";
import { savePlanningGroup } from "./actions";

export function GroupSettings({ slug, group }: { slug: string; group: PlanningGroup }) {
  const [result, save, pending] = useActionState(savePlanningGroup.bind(null, slug, group.id), {});
  return <details className="rounded-md border border-border p-3">
    <summary className="min-h-9 cursor-pointer font-medium">Stock summary settings</summary>
    <form action={save} className="space-y-2">
      <fieldset disabled={pending} className="grid gap-2 sm:grid-cols-3">
        <label>Planning unit
          <select name="basis" className={stationControl} defaultValue={group.basis ?? "auto"}>
            <option value="auto">Automatic</option><option value="count">Counting units</option><option value="kg">Verified kilograms</option>
          </select>
        </label>
        <input type="hidden" name="breakdown" value={group.breakdown} />
        <p className="self-center text-sm">Edit the shared display order and grouping in Product Groups.</p>
        <label>Restock lead time in days
          <input className={stationControl} type="number" name="restockDays" min="1" max="90" defaultValue={group.restockDays ?? ""} />
        </label>
        <label>Extra stock days
          <input className={stationControl} type="number" name="bufferDays" min="0" max="30" defaultValue={group.bufferDays} required />
        </label>
        <label className="sm:col-span-3">Which items can substitute when planning restock?
          <select name="substitution" className={stationControl}
            defaultValue={group.substitutes ? "group" : group.cardSubstitutes ? "card" : "item"}>
            <option value="item">Replenish each item separately</option>
            <option value="card">Items within the same choice, such as brands of Buo</option>
            <option value="group">Any item within this product group</option>
          </select>
        </label>
      </fieldset>
      <button className={stationPrimary} disabled={pending}>{pending ? "Saving…" : "Save group settings"}</button>
      {result.error && <p role="alert">{result.error}</p>}
      {result.message && <p role="status">{result.message}</p>}
    </form>
  </details>;
}
