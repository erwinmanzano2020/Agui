"use client";

import { useActionState, useState } from "react";
import type { CatalogChoice } from "@/lib/db.types";
import { stationControl, stationPrimary } from "../../../station-controls";
import { addCatalogOption } from "../catalog-management-actions";
import { catalogOptionKinds, choicesFor } from "../catalog-options";

export function OptionManager({ slug, options }: { slug: string; options: CatalogChoice[] }) {
  const [kind, setKind] = useState<CatalogChoice["kind"]>("unit");
  const [department, setDepartment] = useState("");
  const [label, setLabel] = useState("");
  const [result, save, pending] = useActionState(addCatalogOption.bind(null, slug), {});
  const existing = choicesFor(options, kind, kind === "category" ? department : "");
  const duplicate = existing.some((value) => value.toLowerCase() === label.trim().toLowerCase());
  const matches = existing.filter((value) => value.toLowerCase().includes(label.trim().toLowerCase()));
  return <div className="space-y-4">
    <form action={save} className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-4">
      <label className="text-sm font-medium">Option type
        <select className={stationControl} name="kind" value={kind}
          onChange={(event) => {setKind(event.target.value as CatalogChoice["kind"]); setLabel("");}}>
          {catalogOptionKinds.map(([value, title]) => <option key={value} value={value}>{title}</option>)}
        </select>
      </label>
      {kind === "category" && <label className="text-sm font-medium">Department
        <select className={stationControl} name="parent" value={department} onChange={(event) => setDepartment(event.target.value)}>
          <option value="">No department</option>
          {choicesFor(options, "department").map((value) => <option key={value}>{value}</option>)}
        </select>
      </label>}
      <label className="min-w-48 flex-1 text-sm font-medium">New option
        <input name="label" className={stationControl} value={label} onChange={(event) => setLabel(event.target.value)}
          maxLength={kind === "unit" ? 30 : 80} required />
      </label>
      <button className={stationPrimary} disabled={pending || !label.trim() || duplicate}>{pending ? "Saving…" : "Add option"}</button>
      {duplicate && <p className="w-full text-sm">This option is already available.</p>}
      {result.error && <p role="alert" className="w-full text-sm">{result.error}</p>}
      {result.message && <p role="status" className="w-full text-sm">{result.message}</p>}
    </form>
    <section className="rounded-xl border border-border bg-card p-4">
      <h2 className="font-semibold">{label.trim() ? "Matching options" : "Available options"}</h2>
      {matches.length ? <ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
        {matches.map((value) => <li key={value}>{value}</li>)}
      </ul> : <p className="mt-2 text-sm text-muted-foreground">No matching options.</p>}
    </section>
  </div>;
}
