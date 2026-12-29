"use client";

import { useState, useSyncExternalStore } from "react";
import styles from "./station-frame.module.css";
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

export function StationKeyboard({ query, setQuery, onDismiss, entry, searchLabel }: {
  query: string;
  setQuery: (value: string) => void;
  onDismiss: () => void;
  entry?: { allowClear?:boolean; limit?:number; numeric?:boolean; whole?:boolean; label: string; actionLabel?: string; inputLabel?: string; onSave: (value: string) => void };
  searchLabel?: { title: string; inputLabel: string };
}) {
  const [showNumbers, setShowNumbers] = useState(false);
  const [shift, setShift] = useState(!!entry && !query);
  function append(character: string) {
    if (entry?.numeric && character==="." && query.includes(".")) return;
    setQuery((query + character).slice(0, entry ? entry.limit ?? 120 : undefined));
    if (entry && /[A-Z]/.test(character)) setShift(false);
  }
  const keyStyle = "min-h-11 min-w-0 flex-1 rounded-md border border-border bg-card px-1 font-semibold active:bg-muted";

  return <StationDialog title={entry?.label ?? searchLabel?.title ?? "Search products"} onDismiss={onDismiss}>
    <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); if (entry) { if (entry.allowClear || query.trim()) entry.onSave(query.trim()); } else onDismiss(); }}>
      <input type={entry ? "text" : "search"} aria-label={entry ? entry.inputLabel ?? "Name" : searchLabel?.inputLabel ?? "Search product names"} className={stationControl} value={query}
        maxLength={entry ? entry.limit ?? 120 : undefined} autoComplete={entry ? "off" : undefined}
        inputMode="none" data-dialog-initial-focus onChange={(event) => setQuery(event.target.value)} />
      {(entry?.numeric ? ["789","456","123",entry.whole?"0":"0."] : showNumbers && entry ? [numbers[0], "-./'", "#+_,:"] : showNumbers ? numbers : letters).map((row) => <div className="flex gap-1" key={row}>
        {[...row].map((character) => <button type="button" key={character} className={keyStyle}
          onClick={() => append(shift ? character : character.toLowerCase())}>{entry && !shift ? character.toLowerCase() : character}</button>)}
      </div>)}
      <div className="flex flex-wrap gap-1">
        {entry && !entry.numeric && !showNumbers && <button type="button" className={stationSecondary} aria-pressed={shift} onClick={() => setShift(!shift)}>Shift</button>}
        {!entry?.numeric && <button type="button" className={stationSecondary} onClick={() => setShowNumbers(!showNumbers)}>{showNumbers ? "ABC" : "123"}</button>}
        <button type="button" className={stationSecondary} onClick={() => { setQuery(""); setShift(!!entry); }}>Clear</button>
        {!entry?.numeric && <button type="button" className={keyStyle} onClick={() => append(" ")}>Space</button>}
        <button type="button" className={stationSecondary} aria-label={entry ? "Delete last character" : "Delete search character"} onClick={() => setQuery(query.slice(0, -1))}>⌫</button>
      </div>
      <button className={stationPrimary + " w-full"} disabled={!!entry && ((!entry.allowClear && !query.trim()) || (!!entry.numeric && !!query && !(entry.whole ? /^\d+$/ : /^\d+(\.\d{1,3})?$/).test(query)))}>{entry ? entry.actionLabel ?? "Use name" : "Show results"}</button>
    </form>
  </StationDialog>;
}

export function StationSearchKeyboard(props: Omit<Parameters<typeof StationKeyboard>[0], "entry">) {
  return <StationKeyboard {...props} />;
}

export function StationProductSearch({ query, setQuery }: {
  query: string; setQuery: (value: string) => void;
}) {
  const stationScreen = useStationScreen();
  const [open, setOpen] = useState(false);
  return <div className={styles.productSearch}>
    <input type="search" inputMode={stationScreen ? "none" : "search"} aria-label="Search products" value={query}
      onClick={() => { if (stationScreen) setOpen(true); }} onChange={(event) => setQuery(event.target.value)}
      placeholder="Search name, brand, or size"
      className="min-h-11 min-w-0 flex-1 rounded-lg border border-border bg-card px-3 py-2 text-base" />
    {stationScreen && <button type="button" aria-label="Search keyboard" title="Search keyboard"
      className="grid size-11 shrink-0 place-items-center rounded-lg border border-border"
      onClick={() => setOpen(true)}>
      <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
        <rect x="2" y="5" width="20" height="14" rx="2" />
        <path d="M6 9h1m3 0h1m3 0h1m3 0h.1M6 13h1m3 0h1m3 0h.1M9 16h6" />
      </svg>
    </button>}
    {open && <StationSearchKeyboard query={query} setQuery={setQuery} onDismiss={() => setOpen(false)} />}
  </div>;
}

export function StationNameKeyboard({ label, initial, onSave, onDismiss, actionLabel, inputLabel }: {
  label: string; initial: string; actionLabel?: string; inputLabel?: string; onSave: (value: string) => void; onDismiss: () => void;
}) {
  const [name, setName] = useState(initial);
  return <StationKeyboard query={name} setQuery={setName} onDismiss={onDismiss} entry={{ label, onSave, actionLabel, inputLabel }} />;
}
