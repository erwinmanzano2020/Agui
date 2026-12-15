"use client";

import { useActionState, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import type { Database } from "@/lib/db.types";
import { stationControl, stationPrimary, stationSecondary } from "../../station-controls";
import { saveDeviceSetup } from "./actions";

type Setup = Database["public"]["Functions"]["operations_hq_device_setup"]["Returns"];
const panel = "space-y-3 rounded-2xl border border-border bg-card p-5";

function SetupForm({ slug, children, className }: { slug: string; children: ReactNode; className?: string }) {
  const [result, action, pending] = useActionState(saveDeviceSetup.bind(null, slug), {});
  const [copied, setCopied] = useState<string>();
  const codeInput = useRef<HTMLInputElement>(null);
  return <form action={action} className={className}>
    <fieldset disabled={pending} className="space-y-3">{children}</fieldset>
    {result.error && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">{result.error}</p>}
    {result.success && <p role="status" className="mt-2 text-sm">{result.success}</p>}
    {result.code && <div className="mt-3 flex flex-wrap items-end gap-2">
      <label className="min-w-0 flex-1 text-sm font-medium">Pairing code
        <input ref={codeInput} className={stationControl + " font-mono"} readOnly value={result.code} onFocus={(event) => event.target.select()} />
      </label>
      <button type="button" className={stationSecondary} onClick={async () => {
        try {
          await navigator.clipboard.writeText(result.code ?? "");
          setCopied(result.code);
        } catch {
          codeInput.current?.focus();
          codeInput.current?.select();
        }
      }}>{copied === result.code ? "Copied" : "Copy code"}</button>
    </div>}
  </form>;
}

export function DeviceSetup({ slug, data }: { slug: string; data: Setup }) {
  const branchNames = new Map(data.branches.map((b) => [b.id, b.name]));
  return <div className="space-y-4">
    <section className={panel}>
      <h2 className="text-xl font-semibold">Pair a device</h2>
      <p>Generate a code, then open <Link className="font-semibold underline" href={`/hq-device/${slug}`}>Inventory Control Center on the touchscreen</Link> and enter the code.</p>
      <SetupForm slug={slug}>
        <label className="block">Device name<input className={stationControl} name="label" required maxLength={80} placeholder="Warehouse touchscreen" /></label>
        <label className="block">Branch<select className={stationControl} name="target" required>
          {data.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select></label>
        <button name="intent" value="pair" className={stationPrimary} disabled={!data.branches.length}>Create pairing code</button>
      </SetupForm>
      {data.devices.map((device) => <SetupForm key={device.id} slug={slug} className="border-t border-border pt-3">
        <input name="target" type="hidden" value={device.id} />
        <p>{device.name} · {branchNames.get(device.branch)} · {device.paired ? "Paired" : "Waiting for pairing"}</p>
        <button name="intent" value="revoke" className={stationSecondary}>Revoke device access</button>
      </SetupForm>)}
    </section>
    <section className={panel}>
      <h2 className="text-xl font-semibold">Staff permissions</h2>
      <p>Choose the tasks each staff member can confirm at their assigned branch. Set a personal six-digit PIN the first time.</p>
      {data.people.length ? data.people.map((person) => <SetupForm key={person.id} slug={slug} className="border-t border-border pt-3">
        <input name="target" type="hidden" value={person.id} />
        <p className="font-semibold">{person.name} <span className="text-sm font-normal">· {branchNames.get(person.branch)} · {person.enabled ? "Allowed" : "No access"}</span></p>
        <div className="flex flex-wrap gap-x-4">
          <label className="flex min-h-11 items-center gap-2"><input type="checkbox" name="send" defaultChecked={person.send ?? person.enabled} /> Send stock</label>
          <label className="flex min-h-11 items-center gap-2"><input type="checkbox" name="receive" defaultChecked={person.receive} /> Receive stock</label>
          <label className="flex min-h-11 items-center gap-2"><input type="checkbox" name="process" defaultChecked={person.process} /> Processing</label>
          <label className="flex min-h-11 items-center gap-2"><input type="checkbox" name="return" defaultChecked={person.canReturn} /> Return stock</label>
          <label className="flex min-h-11 items-center gap-2"><input type="checkbox" name="check-return" defaultChecked={person.canCheckReturn} /> Decide held returns</label>
          <label className="flex min-h-11 items-center gap-2"><input type="checkbox" name="count" defaultChecked={person.canCount} /> Count stock</label>
        </div>
        <label className="block max-w-60">{person.enabled ? "New PIN (optional)" : "Personal PIN"}
          <input className={stationControl} type="password" name="pin" inputMode="numeric" autoComplete="new-password" maxLength={6} />
        </label>
        <div className="flex flex-wrap gap-2">
          <button name="intent" value="tasks" className={stationPrimary}>Save permissions</button>
          {person.enabled && <button name="intent" value="remove" className={stationSecondary}>Remove station access</button>}
        </div>
      </SetupForm>) : <p>Assign active staff to a branch to set up their PINs.</p>}
    </section>
  </div>;
}
