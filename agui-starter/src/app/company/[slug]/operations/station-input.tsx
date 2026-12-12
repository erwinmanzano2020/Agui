"use client";

import { useState, useSyncExternalStore } from "react";
import { StationDialog, stationControl, stationPrimary, stationSecondary } from "./station-dialog";

const stationScreen = "(min-width: 960px) and (min-height: 520px)";
function subscribe(listener: () => void) {
  const media = window.matchMedia(stationScreen);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}
function isStationScreen() { return window.matchMedia(stationScreen).matches; }
function isServerScreen() { return false; }

export function useStationScreen() {
  return useSyncExternalStore(subscribe, isStationScreen, isServerScreen);
}

const letters = ["QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"];
const numbers = ["1234567890", "-./", "#+_"];

function StationKeyboard({ query, setQuery, onDismiss, entry }: {
  query: string;
  setQuery: (value: string) => void;
  onDismiss: () => void;
  entry?: { label: string; actionLabel?: string; inputLabel?: string; onSave: (value: string) => void };
}) {
  const [showNumbers, setShowNumbers] = useState(false);
  const [shift, setShift] = useState(!!entry && !query);
  function append(character: string) {
    setQuery((query + character).slice(0, entry ? 120 : undefined));
    if (entry && /[A-Z]/.test(character)) setShift(false);
  }
  const keyStyle = "min-h-11 min-w-0 flex-1 rounded-md border border-border px-1 font-semibold active:bg-[hsl(var(--bg-hsl))]";

  return <StationDialog title={entry?.label ?? "Search products"} onDismiss={onDismiss}>
    <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); if (entry) { if (query.trim()) entry.onSave(query.trim()); } else onDismiss(); }}>
      <input type={entry ? "text" : "search"} aria-label={entry ? entry.inputLabel ?? "Name" : "Search product names"} className={stationControl} value={query}
        maxLength={entry ? 120 : undefined} autoComplete={entry ? "off" : undefined}
        inputMode="none" data-dialog-initial-focus onChange={(event) => setQuery(event.target.value)} />
      {(showNumbers && entry ? [numbers[0], "-./'", "#+_"] : showNumbers ? numbers : letters).map((row) => <div className="flex gap-1" key={row}>
        {[...row].map((character) => <button type="button" key={character} className={keyStyle}
          onClick={() => append(shift ? character : character.toLowerCase())}>{entry && !shift ? character.toLowerCase() : character}</button>)}
      </div>)}
      <div className="flex flex-wrap gap-1">
        {entry && !showNumbers && <button type="button" className={stationSecondary} aria-pressed={shift} onClick={() => setShift(!shift)}>Shift</button>}
        <button type="button" className={stationSecondary} onClick={() => setShowNumbers(!showNumbers)}>{showNumbers ? "ABC" : "123"}</button>
        <button type="button" className={stationSecondary} onClick={() => setQuery("")}>Clear</button>
        <button type="button" className={keyStyle} onClick={() => append(" ")}>Space</button>
        <button type="button" className={stationSecondary} aria-label={entry ? "Delete last character" : "Delete search character"} onClick={() => setQuery(query.slice(0, -1))}>⌫</button>
      </div>
      <button className={stationPrimary + " w-full"} disabled={!!entry && !query.trim()}>{entry ? entry.actionLabel ?? "Use name" : "Show results"}</button>
    </form>
  </StationDialog>;
}

export function StationSearchKeyboard(props: Omit<Parameters<typeof StationKeyboard>[0], "entry">) {
  return <StationKeyboard {...props} />;
}

export function StationNameKeyboard({ label, initial, onSave, onDismiss, actionLabel, inputLabel }: {
  label: string; initial: string; actionLabel?: string; inputLabel?: string; onSave: (value: string) => void; onDismiss: () => void;
}) {
  const [name, setName] = useState(initial);
  return <StationKeyboard query={name} setQuery={setName} onDismiss={onDismiss} entry={{ label, onSave, actionLabel, inputLabel }} />;
}
