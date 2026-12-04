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

export function StationSearchKeyboard({ query, setQuery, onDismiss }: {
  query: string;
  setQuery: (value: string) => void;
  onDismiss: () => void;
}) {
  const [showNumbers, setShowNumbers] = useState(false);
  const keyStyle = "min-h-11 min-w-0 flex-1 rounded-md border border-border px-1 font-semibold active:bg-[hsl(var(--bg-hsl))]";

  return <StationDialog title="Search products" onDismiss={onDismiss}>
    <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); onDismiss(); }}>
      <input type="search" aria-label="Search product names" className={stationControl} value={query}
        inputMode="none" data-dialog-initial-focus onChange={(event) => setQuery(event.target.value)} />
      {(showNumbers ? numbers : letters).map((row) => <div className="flex gap-1" key={row}>
        {[...row].map((character) => <button type="button" key={character} className={keyStyle}
          onClick={() => setQuery(query + character.toLowerCase())}>{character}</button>)}
      </div>)}
      <div className="flex gap-1">
        <button type="button" className={stationSecondary} onClick={() => setShowNumbers(!showNumbers)}>{showNumbers ? "ABC" : "123"}</button>
        <button type="button" className={stationSecondary} onClick={() => setQuery("")}>Clear</button>
        <button type="button" className={keyStyle} onClick={() => setQuery(query + " ")}>Space</button>
        <button type="button" className={stationSecondary} aria-label="Delete search character" onClick={() => setQuery(query.slice(0, -1))}>⌫</button>
      </div>
      <button className={stationPrimary + " w-full"}>Show results</button>
    </form>
  </StationDialog>;
}
