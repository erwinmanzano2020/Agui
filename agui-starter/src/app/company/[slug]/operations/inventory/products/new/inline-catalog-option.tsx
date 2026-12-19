"use client";

import { useState, useTransition } from "react";
import type { CatalogChoice } from "@/lib/db.types";
import { StationDialog, stationControl, stationPrimary } from "../../../station-dialog";
import { addCatalogOption } from "../catalog-management-actions";

export function InlineCatalogOption({ slug, kind, title, parent = "", onSave }: {
  slug: string; kind: CatalogChoice["kind"]; title: string; parent?: string; onSave: (option: CatalogChoice) => void;
}) {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [error, setError] = useState("");
  const [pending, startSaving] = useTransition();
  const heading = "Add " + title;
  function save() {
    if (!label.trim() || pending) return;
    setError("");
    const data = new FormData();
    data.set("kind", kind);
    data.set("parent", parent);
    data.set("label", label);
    startSaving(async () => {
      const result = await addCatalogOption(slug, {}, data);
      if (!result.option) return setError(result.error ?? "Could not save this option.");
      onSave(result.option);
      setOpen(false);
    });
  }
  return <>
    <button type="button" className="min-h-10 text-sm font-medium underline" onClick={() => {
      setLabel(""); setError(""); setOpen(true);
    }}>+ {heading}</button>
    {open && <StationDialog title={heading} subtitle={parent || undefined} onDismiss={pending ? undefined : () => setOpen(false)}>
      <div className="space-y-3">
        <label className="block font-medium">Name
          <input className={stationControl} value={label} maxLength={kind === "unit" ? 30 : 80} data-dialog-initial-focus
            onChange={(event) => setLabel(event.target.value)} onKeyDown={(event) => {
              if (event.key === "Enter") { event.preventDefault(); save(); }
            }} />
        </label>
        {error && <p role="alert">{error}</p>}
        <button type="button" disabled={pending || !label.trim()} className={stationPrimary} onClick={save}>
          {pending ? "Saving…" : "Save and select"}
        </button>
      </div>
    </StationDialog>}
  </>;
}
