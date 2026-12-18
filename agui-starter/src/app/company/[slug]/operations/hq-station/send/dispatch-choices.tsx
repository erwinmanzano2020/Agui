"use client";

import { useState } from "react";
import { StationDialog, stationControl, stationSecondary } from "../../station-dialog";
import { StationSearchKeyboard, useStationScreen } from "../../station-input";
import styles from "../../station-frame.module.css";
import { DispatchFieldLegend, DispatchIcon, type DispatchIconName } from "./dispatch-icon";

type Choice = { id: string; name: string; detail?: string };
const inlineLimit = 3;
const searchThreshold = 7;

export function DispatchChoices({ label, icon, options, value, onChange, popupTitle, placeholder, emptyMessage }: {
  label: string;
  icon: DispatchIconName;
  options: Choice[];
  value: string;
  onChange: (id: string) => void;
  popupTitle: string;
  placeholder: string;
  emptyMessage: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const [keyboard, setKeyboard] = useState(false);
  const stationScreen = useStationScreen();
  const selected = options.find((item) => item.id === value);
  const inline = icon === "destination" && options.length <= inlineLimit;
  const searchable = options.length >= searchThreshold;
  const terms = query.trim().toLowerCase().split(/\s+/);
  const results = options.filter(({ name, detail }) => {
    const text = [name, detail].join(" ").toLowerCase();
    return terms.every((term) => text.includes(term));
  });

  function renderChoices(choices: Choice[], close = false) {
    return <div className="grid grid-cols-2 gap-2">
      {choices.map((item) => <button type="button" key={item.id} aria-pressed={value === item.id}
        className={styles.handoffChoice + " min-w-0 wrap-anywhere"}
        onClick={() => { onChange(item.id); if (close) setExpanded(false); }}>
        <span>{item.name}{item.detail && <small className="block font-normal">{item.detail}</small>}</span>
      </button>)}
    </div>;
  }

  return <fieldset className="min-w-0 space-y-2">
    <DispatchFieldLegend name={icon} label={label} />
    {options.length === 0 ? <p className="text-sm text-muted-foreground">{emptyMessage}</p>
      : inline ? renderChoices(options)
        : <button type="button" className={styles.dispatchChoiceTrigger} aria-haspopup="dialog" aria-expanded={expanded}
          aria-label={selected ? `${label}: ${selected.name}` : popupTitle}
          onClick={() => { setQuery(""); setExpanded(true); }}>
          <span>{selected?.name ?? placeholder}</span>
          <DispatchIcon name="expand" />
        </button>}
    {expanded && <StationDialog title={popupTitle} onDismiss={() => setExpanded(false)}>
      {searchable && <div className="mb-3 flex gap-2">
        <input type="search" aria-label="Search name" placeholder="Search name" value={query} className={stationControl}
          inputMode={stationScreen ? "none" : "search"} onChange={(event) => setQuery(event.target.value)}
          onClick={() => { if (stationScreen) setKeyboard(true); }} />
        {stationScreen && <button type="button" className={stationSecondary} onClick={() => setKeyboard(true)}>Keyboard</button>}
      </div>}
      {results.length ? renderChoices(results, true) : <p role="status">No matching names.</p>}
    </StationDialog>}
    {keyboard && <StationSearchKeyboard query={query} setQuery={setQuery}
      onDismiss={() => setKeyboard(false)} searchLabel={{ title: "Search name", inputLabel: "Name to find" }} />}
  </fieldset>;
}
