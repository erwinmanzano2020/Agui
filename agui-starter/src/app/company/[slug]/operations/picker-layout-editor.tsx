"use client";

import { useState, useTransition } from "react";
import type { PickerGroupLayout, PickerLayoutCard, PickerTileAppearance } from "@/lib/operations-picker-layout.types";
import { pickerTileColors, pickerTileLabelLimit } from "./picker-appearance";
import { pickerLayoutAppearance, pickerLayoutCardKey, pickerLayoutCardName } from "./picker-layout";
import { movePickerRow, usePickerDrag } from "./picker-drag";
import { savePickerLayout } from "./picker-layout-actions";
import { PickerTileDetails } from "./picker-tile-details";
import { StationDialog, stationControl, stationPrimary, stationSecondary } from "./station-dialog";
import { StationNameKeyboard, useStationScreen } from "./station-input";
import styles from "./station-frame.module.css";
import type { PickerProduct } from "./types";

export type LayoutEditorGroup = { key: string; title: string; choices: PickerProduct[][]; saved?: PickerGroupLayout; color?: string };

export function PickerLayoutEditor({ workspace, groups, initialGroup, initialCard, onSave, onDismiss }: {
  workspace: string; groups: LayoutEditorGroup[]; initialGroup?: string; initialCard?: string;
  onSave: (key: string, layout: PickerGroupLayout) => void; onDismiss: () => void;
}) {
  const [groupKey, setGroupKey] = useState(initialGroup ?? groups[0].key);
  const group = groups.find((entry) => entry.key === groupKey) ?? groups[0];
  return <LayoutGroupEditor key={group.key} workspace={workspace} groups={groups} group={group}
    setGroup={setGroupKey} initialCard={group.key === initialGroup ? initialCard : undefined} onSave={onSave} onDismiss={onDismiss} />;
}

function LayoutGroupEditor({ workspace, groups, group, setGroup, initialCard, onSave, onDismiss }: {
  workspace: string; groups: LayoutEditorGroup[]; group: LayoutEditorGroup; setGroup: (key: string) => void; initialCard?: string;
  onSave: (key: string, layout: PickerGroupLayout) => void; onDismiss: () => void;
}) {
  const products = new Map(group.choices.map((options) => [pickerLayoutCardKey(options), options]));
  const prior = new Map(group.saved?.cards.map((card) => [card.key, card]));
  const [cards, setCards] = useState<PickerLayoutCard[]>(() => [...products.keys()].map((key) => prior.get(key) ?? { key }));
  const [picked, setPicked] = useState(initialCard ?? cards[0]?.key ?? "");
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState("");
  const [keyboard, setKeyboard] = useState(false);
  const [pending, startSaving] = useTransition();
  const stationScreen = useStationScreen();
  const index = cards.findIndex((card) => card.key === picked);
  const card = cards[index];
  const options = products.get(picked);
  const { list, drag, handle } = usePickerDrag((from, to) => {
    setDirty(true);
    setPicked(from);
    setCards((current) => movePickerRow(current, current.findIndex((row) => row.key === from), current.findIndex((row) => row.key === to)));
  });
  const appearance = options ? pickerLayoutAppearance(group.title, options, card?.appearance, group.color) : { label: "", color: "" };

  function updateAppearance(next: PickerTileAppearance | undefined) {
    setDirty(true);
    setCards((current) => current.map((entry) => entry.key === picked
      ? next ? { key: picked, appearance: next } : { key: picked }
      : entry));
  }

  function move(direction: -1 | 1) {
    const destination = index + direction;
    if (index < 0 || destination < 0 || destination >= cards.length) return;
    setDirty(true);
    setCards((current) => movePickerRow(current, index, destination));
  }

  function save() {
    setError("");
    startSaving(async () => {
      try {
        const result = await savePickerLayout(workspace, group.key, group.saved?.revision ?? 0, cards);
        if (result.revision !== undefined) onSave(group.key, { revision: result.revision, cards });
        else setError(result.error);
      } catch {
        setError("Could not save the layout. Try again.");
      }
    });
  }

  return <>
    <StationDialog title="Edit layout" subtitle="Shared by Receive and Send" wide onDismiss={pending ? undefined : onDismiss}>
      <label className="block font-semibold">Product group
        <select className={stationControl} value={group.key} disabled={dirty || pending}
          onChange={(event) => setGroup(event.target.value)}>
          {groups.map((entry) => <option key={entry.key} value={entry.key}>{entry.title}</option>)}
        </select>
      </label>
      <div className="mt-3 grid gap-4 sm:grid-cols-2">
        <div ref={list} className="max-h-[46dvh] space-y-1 overflow-auto px-1" role="region" aria-label="Card order">
          {cards.map((entry, position) => {
            const name = pickerLayoutCardName(products.get(entry.key)!);
            return <div key={entry.key} data-reorder-key={entry.key} data-dragging={drag?.from === entry.key} data-drop-target={drag?.to === entry.key && drag.from !== entry.key}
              className={styles.reorderRow}>
              <button type="button" disabled={pending} className={styles.dragHandle} aria-label={"Drag " + name}
                {...handle(entry.key)}><span aria-hidden="true">⠿</span></button>
              <button type="button" className={stationSecondary + " hq-choice w-full justify-start text-left"}
                aria-pressed={picked === entry.key} disabled={pending} onClick={() => setPicked(entry.key)}>
                <span className="mr-2 tabular-nums" aria-hidden="true">{position + 1}.</span>{name}
              </button>
            </div>;
          })}
        </div>
        {options && <div className="space-y-3">
          <div className={styles.sheetCell} data-tile-color={appearance.color || undefined} data-stock="available">
            <PickerTileDetails label={pickerLayoutCardName(options)} bigLabel={appearance.label} />
          </div>
          {options.length > 1 && <p className="text-sm">This card is shared by {options.length} variants.</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={stationSecondary} disabled={pending || index <= 0} onClick={() => move(-1)}>Move earlier</button>
            <button type="button" className={stationSecondary} disabled={pending || index >= cards.length - 1} onClick={() => move(1)}>Move later</button>
          </div>
          <label className="block text-sm font-semibold">Big label
            <input className={stationControl} maxLength={pickerTileLabelLimit} value={card?.appearance?.label ?? appearance.label}
              inputMode={stationScreen ? "none" : undefined} disabled={pending}
              onClick={() => { if (stationScreen) setKeyboard(true); }}
              onChange={(event) => updateAppearance({ label: event.target.value, color: appearance.color })} />
          </label>
          <label className="block text-sm font-semibold">Tile color
            <select name="layout_tile_color" className={stationControl} value={appearance.color} disabled={pending}
              onChange={(event) => updateAppearance({ label: card?.appearance?.label ?? appearance.label, color: event.target.value })}>
              {pickerTileColors.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          {card?.appearance && <button type="button" className={stationSecondary} disabled={pending}
            onClick={() => updateAppearance(undefined)}>{options.length > 1 ? "Use group default" : "Use product appearance"}</button>}
        </div>}
      </div>
      {error && <p className="mt-2" role="alert">{error}</p>}
      <p className="mt-2 text-sm text-muted-foreground" role="status">{dirty && !pending ? "Unsaved changes" : ""}</p>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className={stationSecondary} disabled={pending} onClick={onDismiss}>{dirty ? "Discard changes" : "Cancel"}</button>
        <button type="button" className={stationPrimary} disabled={pending || !dirty} onClick={save}>
          {pending ? "Saving…" : "Save layout"}
        </button>
      </div>
    </StationDialog>
    {keyboard && <StationNameKeyboard label="Big label" initial={card?.appearance?.label ?? appearance.label}
      actionLabel="Use label" onDismiss={() => setKeyboard(false)} onSave={(value) => {
        updateAppearance({ label: value.trim().slice(0, pickerTileLabelLimit), color: appearance.color });
        setKeyboard(false);
      }} />}
  </>;
}
