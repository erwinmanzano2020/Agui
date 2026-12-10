"use client";

import { stationControl, stationSecondary } from "@/app/company/[slug]/operations/station-controls";

export type StationOperator = { id: string; name: string };

export function OperatorFields({ people, employee, setEmployee, label, pin, setPin, pending, lockEmployee = false }: {
  people: StationOperator[];
  employee: string;
  setEmployee: (id: string) => void;
  label: string;
  pin: string;
  setPin: (pin: string) => void;
  pending: boolean;
  lockEmployee?: boolean;
}) {
  return <fieldset disabled={pending} className="space-y-2">
    <label className="block space-y-1 font-medium">
      <span>{label}</span>
      <select className={stationControl} value={employee} disabled={lockEmployee} onChange={(event) => {
        setEmployee(event.target.value);
        setPin("");
      }}>
        <option value="">Choose a staff member</option>
        {people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
      </select>
    </label>
    {employee && <OperatorPin pin={pin} setPin={setPin} />}
  </fieldset>;
}

export function OperatorPin({ pin, setPin, touchOnly = false }: {
  pin: string;
  setPin: (pin: string) => void;
  touchOnly?: boolean;
}) {
  return <>
      <label className="block space-y-1 font-medium">
        <span>Personal PIN</span>
        <input className={stationControl} type="password" inputMode={touchOnly ? "none" : "numeric"} autoComplete="off"
          data-dialog-initial-focus={touchOnly ? "" : undefined}
          maxLength={6} value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 6))} />
      </label>
      <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="PIN keypad">
        {["1","2","3","4","5","6","7","8","9","0"].map((digit) => <button type="button" key={digit}
          className={stationSecondary} disabled={pin.length === 6} onClick={() => setPin(pin + digit)}>{digit}</button>)}
        <button type="button" className={stationSecondary + " col-span-2"} disabled={!pin}
          onClick={() => setPin(pin.slice(0, -1))}>Delete last digit</button>
      </div>
  </>;
}
