"use client";

import { useState, useTransition } from "react";
import type { PickerGroupOrder } from "@/lib/operations-picker-layout.types";
import { savePickerGroupOrder } from "./picker-layout-actions";
import { movePickerRow, usePickerDrag } from "./picker-drag";
import { StationDialog, stationPrimary, stationSecondary } from "./station-dialog";
import styles from "./station-frame.module.css";

export function PickerGroupOrderEditor({ workspace, groups, revision, onSave, onDismiss }: {
  workspace: string; groups: { key: string; title: string }[]; revision: number;
  onSave: (order: PickerGroupOrder) => void; onDismiss: () => void;
}) {
  const [rows, setRows] = useState(groups);
  const [picked, setPicked] = useState(groups[0]?.key ?? "");
  const [error, setError] = useState("");
  const [pending, startSaving] = useTransition();
  const index = rows.findIndex((row) => row.key === picked);
  const { list, drag, handle } = usePickerDrag((from, to) => {
    setPicked(from);
    setRows((current) => movePickerRow(current, current.findIndex((row) => row.key === from), current.findIndex((row) => row.key === to)));
  });

  function save() {
    setError("");
    startSaving(async () => {
      try {
        const keys = rows.map((row) => row.key);
        const result = await savePickerGroupOrder(workspace, revision, keys);
        if (result.revision !== undefined) onSave({ revision: result.revision, keys });
        else setError(result.error);
      } catch {
        setError("Could not save the group order. Try again.");
      }
    });
  }

  return <StationDialog title="Reorder product groups" subtitle="Shared by Receive and Send" wide onDismiss={pending ? undefined : onDismiss}>
    <div ref={list} className="max-h-[53dvh] space-y-1 overflow-auto px-1" role="region" aria-label="Product group order">
      {rows.map((row) => <div key={row.key} data-reorder-key={row.key} data-dragging={drag?.from === row.key} data-drop-target={drag?.to === row.key && drag.from !== row.key}
        className={styles.reorderRow}>
        <button type="button" disabled={pending} className={styles.dragHandle} aria-label={"Drag " + row.title}
          {...handle(row.key)}><span aria-hidden="true">⠿</span></button>
        <button type="button" disabled={pending} className={stationSecondary + " hq-choice w-full justify-start text-left"}
          aria-pressed={picked === row.key} onClick={() => setPicked(row.key)}>{row.title}</button>
      </div>)}
    </div>
    <div className="mt-3 flex flex-wrap gap-2">
      <button type="button" className={stationSecondary} disabled={pending || index <= 0}
        onClick={() => setRows((current) => movePickerRow(current, index, index - 1))}>Move earlier</button>
      <button type="button" className={stationSecondary} disabled={pending || index >= rows.length - 1}
        onClick={() => setRows((current) => movePickerRow(current, index, index + 1))}>Move later</button>
    </div>
    {error && <p className="mt-2" role="alert">{error}</p>}
      <p className="mt-2 text-sm text-muted-foreground" role="status">{rows !== groups && !pending ? "Unsaved changes" : ""}</p>
    <div className="mt-4 flex justify-end gap-2">
      <button type="button" className={stationSecondary} disabled={pending} onClick={onDismiss}>{rows !== groups ? "Discard changes" : "Cancel"}</button>
      <button type="button" className={stationPrimary} disabled={pending || rows === groups} onClick={save}>
        {pending ? "Saving…" : "Save group order"}
      </button>
    </div>
  </StationDialog>;
}
