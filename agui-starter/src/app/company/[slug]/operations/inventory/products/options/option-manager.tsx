"use client";

import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { CatalogChoice } from "@/lib/db.types";
import { StationDialog, stationControl, stationPrimary, stationSecondary } from "../../../station-dialog";
import { addCatalogOption, changeCatalogOption } from "../catalog-management-actions";
import { catalogOptionKinds, choicesFor } from "../catalog-options";

type ManagedOption = CatalogChoice & { used: number };
type Mode = "rename" | "merge" | "archive" | "restore";

export function OptionManager({ slug, options }: { slug: string; options: ManagedOption[] }) {
  const [kind, setKind] = useState<CatalogChoice["kind"]>("unit");
  const [department, setDepartment] = useState("");
  const [label, setLabel] = useState("");
  const [result, save, pending] = useActionState(addCatalogOption.bind(null, slug), {});
  const [edit, setEdit] = useState<{ option: ManagedOption; mode: Mode } | null>(null);
  const [target, setTarget] = useState("");
  const [feedback, setFeedback] = useState<{ error?: string; message?: string }>({});
  const [changing, startChange] = useTransition();
  const router = useRouter();
  const scope = kind === "category" ? department.toLowerCase() : "";
  const existing = options.filter((option) => option.kind === kind && option.parent === scope);
  const duplicate = existing.find((value) => value.label.toLowerCase() === label.trim().toLowerCase());
  const matches = existing.filter((value) => value.label.toLowerCase().includes(label.trim().toLowerCase()))
    .sort((a, b) => Number(!!a.archived) - Number(!!b.archived) || a.label.localeCompare(b.label));

  function choose(option: ManagedOption, mode: Mode) {
    setFeedback({}); setTarget(mode === "rename" ? option.label : ""); setEdit({ option, mode });
  }
  function confirm() {
    if (!edit) return;
    startChange(async () => {
      const next = await changeCatalogOption(slug, edit.option, edit.mode, target);
      setFeedback(next);
      if (next.message) { setEdit(null); setLabel(""); router.refresh(); }
    });
  }

  return <div className="space-y-4">
    <form action={save} className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-4">
      <label className="text-sm font-medium">Option type
        <select className={stationControl} name="kind" value={kind}
          onChange={(event) => { setKind(event.target.value as CatalogChoice["kind"]); setLabel(""); }}>
          {catalogOptionKinds.map(([value, title]) => <option key={value} value={value}>{title}</option>)}
        </select>
      </label>
      {kind === "category" && <label className="text-sm font-medium">Department
        <select className={stationControl} name="parent" value={department} onChange={(event) => setDepartment(event.target.value)}>
          <option value="">No department</option>
          {choicesFor(options.map((option) => ({ ...option, archived: false })), "department").map((value) => <option key={value}>{value}</option>)}
        </select>
      </label>}
      <label className="min-w-48 flex-1 text-sm font-medium">New option
        <input name="label" className={stationControl} value={label} onChange={(event) => setLabel(event.target.value)}
          maxLength={kind === "unit" ? 30 : 80} required />
      </label>
      <button className={stationPrimary} disabled={pending || !label.trim() || !!duplicate}>{pending ? "Saving…" : "Add option"}</button>
      {duplicate && <p className="w-full text-sm">{duplicate.archived ? "This option is archived. Restore it below." : "This option is already available."}</p>}
      {result.error && <p role="alert">{result.error}</p>}
      {result.message && <p role="status">{result.message}</p>}
    </form>
    <section className="rounded-xl border border-border bg-card p-4">
      <h2 className="font-semibold">{label.trim() ? "Matching options" : "Available options"}</h2>
      {feedback.message && <p role="status">{feedback.message}</p>}
      {matches.length ? <ul className="mt-2 divide-y divide-border">
        {matches.map((value) => <li key={value.label} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <div><strong>{value.label}</strong><p className="text-sm text-muted-foreground">{value.used} {value.used === 1 ? "product" : "products"}{value.archived ? " · Archived" : ""}</p></div>
          <div className="flex flex-wrap gap-2">
            {value.archived ? <button type="button" className={stationSecondary} onClick={() => choose(value, "restore")}>Restore</button> : <>
              <button type="button" className={stationSecondary} onClick={() => choose(value, "rename")}>Rename</button>
              <button type="button" className={stationSecondary} disabled={existing.every((item) => item.archived || item.label === value.label)} onClick={() => choose(value, "merge")}>Merge</button>
              <button type="button" className={stationSecondary} onClick={() => choose(value, "archive")}>Archive</button>
            </>}
          </div>
        </li>)}
      </ul> : <p className="mt-2 text-sm text-muted-foreground">No matching options.</p>}
    </section>
    {edit && <StationDialog title={edit.mode[0].toUpperCase() + edit.mode.slice(1) + " " + edit.option.label}
      onDismiss={changing ? undefined : () => setEdit(null)}>
      <div className="space-y-3">
        <p>{edit.option.used} {edit.option.used === 1 ? "product uses" : "products use"} this option.</p>
        {kind === "unit" && (edit.mode === "rename" || edit.mode === "merge") && <p>Updates the reusable choice. Existing products keep their recorded units and conversions.</p>}
        {edit.mode === "archive" && <p>Existing records keep this value. It becomes unavailable for new selections.</p>}
        {edit.mode === "rename" && <label className="block">New name<input className={stationControl} value={target}
          onChange={(event) => setTarget(event.target.value)} maxLength={kind === "unit" ? 30 : 80} /></label>}
        {edit.mode === "merge" && <label className="block">Merge into
          <select className={stationControl} value={target} onChange={(event) => setTarget(event.target.value)}>
            <option value="">Choose the option to retain</option>
            {existing.filter((item) => !item.archived && item.label !== edit.option.label)
              .map((item) => <option key={item.label}>{item.label}</option>)}
          </select>
        </label>}
        {feedback.error && <p role="alert">{feedback.error}</p>}
        <button type="button" className={stationPrimary} disabled={changing || ((edit.mode === "rename" || edit.mode === "merge") && !target.trim())}
          onClick={confirm}>{changing ? "Saving…" : "Confirm " + edit.mode}</button>
      </div>
    </StationDialog>}
  </div>;
}
