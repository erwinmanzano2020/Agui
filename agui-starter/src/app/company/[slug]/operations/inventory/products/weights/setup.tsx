"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import type { BoxSetupOption, BoxSetupChange } from "@/lib/db.types";
import { formatNetKg, parseNetKg } from "../../../quantity-format";
import { stationPrimary, stationSecondary, stationControl } from "../../../station-controls";
import styles from "../../../inventory-workspace.module.css";
import { saveBoxSetup } from "./actions";

type Edit = { mode: BoxSetupChange["mode"]; kg: string };
const empty: Edit = { mode: "variable", kg: "" };

export function BoxSetup({ slug, products }: { slug: string; products: BoxSetupOption[] }) {
  const [query, setQuery] = useState("");
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [bulkKg, setBulkKg] = useState("");
  function fillSelected(mode: Edit["mode"]) {
    setEdits(Object.fromEntries(Object.keys(edits).map((id) => [id, { mode, kg: mode === "fixed" ? bulkKg : "" }])));
  }
  const [review, setReview] = useState(false);
  const [busy, start] = useTransition();
  const [message, setMessage] = useState("");
  const [saved, setSaved] = useState(false);
  const visible = products.filter((p) => review ? !!edits[p.id] : (p.group + " " + p.name).toLowerCase().includes(query.trim().toLowerCase()));
  const selected = products.filter((p) => edits[p.id]);
  const changes = selected.map(({ id, version }) => ({
    id, version, mode: edits[id].mode, fixed_g: edits[id].mode === "fixed" ? parseNetKg(edits[id].kg) : null,
  }));
  const invalid = changes.some((c) => c.mode === "fixed" && (!c.fixed_g || c.fixed_g > 100000000));
  function edit(id: string, next: Edit | null) {
    setEdits((current) => {
      const copy = { ...current };
      if (next) copy[id] = next;
      else delete copy[id];
      return copy;
    });
  }
  function submit() {
    if (!review) { setReview(true); return; }
    start(async () => {
      try {
        if (await saveBoxSetup(slug, changes)) {
          setSaved(true);
          setMessage("Saved weight settings for " + changes.length + " products. Existing receipts are unchanged.");
          return;
        }
      } catch {
        setMessage("Could not confirm the save. Reload to check the settings.");
        return;
      }
      setMessage("No changes saved. Reload to check for changes to products or stock.");
    });
  }
  return <section className={styles.content + " space-y-4"}>
    <Link className="underline" href={"/company/" + slug + "/operations/inventory/products"}>← Products</Link>
    {message && <p role="status" className="rounded-lg border border-border p-3">{message}</p>}
    {!saved && <>
      <h2 className="text-lg font-semibold">{review ? "Review changes across all branches" : "Choose box products"}</h2>
      <p>Fixed weight applies to every box on hand. For variable weight, start tracking with the next delivery or dispatch.
        Existing boxes remain unweighed until identified at dispatch or verified by Physical Count. Saved receipts stay unchanged.</p>
      <div className="flex flex-wrap items-center gap-3">
        {!review && <>
          <input type="search" className={stationControl + " max-w-sm"} aria-label="Find a product or group" placeholder="Find a product or group"
            value={query} onChange={(e) => setQuery(e.target.value)} />
          <button className={stationSecondary} onClick={() => visible.filter((p) => p.eligible && !edits[p.id]).forEach((p) =>
            edit(p.id, { mode: p.mode ?? "variable", kg: p.fixed_g ? String(p.fixed_g / 1000) : "" }))}>Select visible</button>
          <button className={stationSecondary} onClick={() => setEdits({})}>Clear selection</button>
        </>}
        {review && <button disabled={busy} className={stationSecondary} onClick={() => setReview(false)}>Back to edit</button>}
        <button className={stationPrimary} disabled={busy || !selected.length || invalid || selected.length > 250} onClick={submit}>
          {busy ? "Saving…" : review ? "Apply changes" : "Review selection"} · {selected.length}
        </button>
      </div>
      {!review && selected.length > 1 && <fieldset className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-3">
        <legend className="px-2 font-medium">Apply to all {selected.length} selected, including hidden rows</legend>
        <button type="button" className={stationSecondary} onClick={() => fillSelected("variable")}>Measure each box</button>
        <input className={stationControl + " max-w-44"} aria-label="Shared fixed kg per box" placeholder="Same kg per box"
          value={bulkKg} onChange={(e) => setBulkKg(e.target.value)} inputMode="decimal" />
        <button type="button" className={stationSecondary} disabled={!parseNetKg(bulkKg) || Number(bulkKg) > 100000}
          onClick={() => fillSelected("fixed")}>Set fixed weight</button>
      </fieldset>}
      {invalid && <p role="alert">Enter 0.001 to 100,000 kg per fixed box, up to three decimals. Check all selected products.</p>}
      {selected.length > 250 && <p role="alert">Select up to 250 products at a time.</p>}
      <div className={styles.panel + " " + styles.setupTable}>
        <table className={styles.table}>
          <thead><tr><th>Product</th><th>Current setting</th><th>Boxes on hand</th><th>New setting</th><th>After setup</th></tr></thead>
          <tbody>{visible.map((p) => {
            const entry = edits[p.id];
            const grams = entry?.mode === "fixed" ? parseNetKg(entry.kg) : null;
            return <tr key={p.id}>
              <td><label className="flex min-h-11 items-center gap-3">
                {!review && <input type="checkbox" className="size-5 shrink-0 accent-[#125742]" checked={!!entry} disabled={!p.eligible} onChange={() =>
                  edit(p.id, entry ? null : { mode: p.mode ?? empty.mode, kg: p.fixed_g ? String(p.fixed_g / 1000) : "" })} />}
                {p.name}
              </label></td>
              <td>{p.fixed_g ? formatNetKg(p.fixed_g) + " / box" : p.mode ? "Variable" : "Count only"}</td>
              <td>{p.quantity}</td>
              <td>{entry && (review ? entry.mode === "fixed" ? entry.kg + " kg / box" : "Variable" : <div className="flex flex-wrap gap-2">
                <select aria-label={"Weight for " + p.name} className={stationControl} value={entry.mode}
                  onChange={(e) => edit(p.id, { ...entry, mode: e.target.value === "fixed" ? "fixed" : "variable" })}>
                  <option value="variable">Measure each box</option><option value="fixed">Fixed kg per box</option>
                </select>
                {entry.mode === "fixed" && <input type="text" inputMode="decimal" className={stationControl} placeholder="Net kg / box"
                  aria-label={"Fixed net kg for " + p.name} value={entry.kg} onChange={(e) => edit(p.id, { ...entry, kg: e.target.value })} />}
              </div>)}</td>
              <td>{!p.eligible ? "Review whole boxes in Physical Count" : !entry ? "—" : entry.mode === "variable"
                ? p.mode === "variable" ? "Keep progress" : p.quantity + " unweighed"
                : grams && grams <= 100000000 ? formatNetKg(p.quantity * grams) : "Enter kg"}</td>
            </tr>;
          })}</tbody>
        </table>
        {!visible.length && <p className="p-4">No matching box products.</p>}
      </div>
    </>}
  </section>;
}
