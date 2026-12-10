"use client";

import { useState } from "react";
import { OperatorPin, type StationOperator } from "@/app/hq-device/[slug]/operator-fields";
import { StationDialog, stationControl, stationPrimary, stationSecondary } from "../station-dialog";

export function ReceivingOperator({ people, employee, setEmployee, pin, setPin, pending, lockEmployee }: {
  people: StationOperator[];
  employee: string;
  setEmployee: (id: string) => void;
  pin: string;
  setPin: (pin: string) => void;
  pending: boolean;
  lockEmployee: boolean;
}) {
  const [dialog, setDialog] = useState<"staff" | "pin" | null>(null);
  const [query, setQuery] = useState("");
  const selected = people.find((person) => person.id === employee);
  const shortRoster = people.length <= 4;
  const matching = people.filter((person) => person.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));

  function choose(id: string) {
    if (employee !== id) {
      setEmployee(id);
      setPin("");
    }
    setDialog("pin");
  }

  return <>
    <fieldset disabled={pending} className="min-w-0">
      <legend className="text-sm font-semibold">Received by</legend>
      <div className="mt-1 flex flex-wrap gap-2">
        {shortRoster ? people.map((person) => (
          <button key={person.id} type="button" aria-pressed={employee === person.id} disabled={lockEmployee}
            className={stationSecondary + " hq-choice wrap-anywhere"} onClick={() => choose(person.id)}>
            {person.name}{employee === person.id && <span className="ml-2" aria-hidden="true">✓</span>}
          </button>
        )) : <button type="button" className={stationSecondary} disabled={lockEmployee} onClick={() => {
          setQuery("");
          setDialog("staff");
        }}>{selected ? `Change receiver · ${selected.name}` : "Choose receiver"}</button>}
        {selected && <button type="button" className={stationSecondary} onClick={() => setDialog("pin")}>
          {pin.length === 6 ? "Edit PIN" : "Enter PIN"}
        </button>}
      </div>
    </fieldset>
    {dialog === "staff" && <StationDialog key="staff" title="Choose who received this delivery" onDismiss={() => setDialog(null)}>
      <label className="block space-y-1 font-medium">
        <span>Search staff</span>
        <input data-dialog-initial-focus className={stationControl} type="search" autoComplete="off"
          value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>
      <div className="mt-3 grid max-h-[45dvh] gap-2 overflow-y-auto" aria-label="Matching staff">
        {matching.map((person) => <button type="button" key={person.id} className={stationSecondary + " text-left"}
          onClick={() => choose(person.id)}>{person.name}</button>)}
        {matching.length === 0 && <p role="status" className="text-sm">No staff match your search.</p>}
      </div>
    </StationDialog>}
    {dialog === "pin" && selected && <StationDialog key="pin" title={`Enter PIN · ${selected.name}`}
      onDismiss={() => setDialog(null)}>
      <form className="mx-auto max-w-sm space-y-3" onSubmit={(event) => {
        event.preventDefault();
        if (pin.length === 6) setDialog(null);
      }}>
        <OperatorPin pin={pin} setPin={setPin} touchOnly />
        <button className={stationPrimary + " w-full"} disabled={pin.length !== 6}>Done</button>
      </form>
    </StationDialog>}
  </>;
}
