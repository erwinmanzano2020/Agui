"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { HeldReturn, ReturnRelease, StationReturns, StockReturnDetails } from "@/lib/db.types";
import { StationDialog, stationControl, stationPrimary, stationSecondary } from "@/app/company/[slug]/operations/station-dialog";
import { StationNameKeyboard } from "@/app/company/[slug]/operations/station-input";
import { formatNetKg, parseNetKg } from "@/app/company/[slug]/operations/quantity-format";
import { findDeviceReleases, saveDeviceReturn } from "./actions";

const date = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });
const number = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 3 });
const panel = "space-y-4 rounded-2xl border border-border bg-card p-5";
const reference = (id: string) => id.slice(0, 8).toUpperCase();
const quantityValue = /^\d{1,7}(?:\.\d{1,3})?$/;
const parseQuantity = (value: string) => value === "" ? 0 : quantityValue.test(value) ? Number(value) : NaN;

type Draft = Parameters<typeof saveDeviceReturn>[3];
type QuantityTarget = { key: string; label: string; unit: string; whole: boolean; max: number };

function DigitKeys({ pin = false, whole = false, disabled, value, onChange }: {
  pin?: boolean; whole?: boolean; disabled?: boolean; value: string; onChange: (value: string) => void;
}) {
  return <div className="hq-quantity-keys" role="group" aria-label={pin ? "PIN keypad" : "Quantity keypad"}>
    {["1","2","3","4","5","6","7","8","9",pin ? "Clear" : ".", "0","Backspace"].map((key) =>
      <button type="button" key={key} className={stationSecondary + " min-h-12 text-lg font-semibold"}
        aria-label={key === "Backspace" ? "Delete last digit" : undefined}
        disabled={disabled || (key === "Backspace" || key === "Clear" ? !value : pin ? value.length >= 6 : key === "." && (whole || value.includes(".")))}
        onClick={() => onChange(key === "Clear" ? "" : key === "Backspace" ? value.slice(0, -1) : value + key)}>
        {key === "Backspace" ? "⌫" : key}
      </button>)}
  </div>;
}

function QuantityDialog({ target, initial, close, apply }: {
  target: QuantityTarget; initial: string; close: () => void; apply: (value: string) => void;
}) {
  const [value, setValue] = useState(initial);
  const amount = parseQuantity(value);
  const invalid = !Number.isFinite(amount) || amount > target.max || (target.whole && !Number.isInteger(amount));
  return <StationDialog title={target.label} subtitle={`Up to ${number.format(target.max)} ${target.unit}`} onDismiss={close}>
    <form className="mx-auto max-w-sm space-y-3" onSubmit={(event) => { event.preventDefault(); if (!invalid) apply(value); }}>
      <label className="block font-medium">{target.unit}
        <input inputMode="none" data-dialog-initial-focus className={stationControl + " text-right text-2xl"}
          value={value} onChange={(event) => setValue(event.target.value)} />
      </label>
      <DigitKeys whole={target.whole} value={value} onChange={(next) => { if (/^\d{0,7}(?:\.\d{0,3})?$/.test(next)) setValue(next); }} />
      <button className={stationPrimary + " w-full"} disabled={invalid}>Use quantity</button>
    </form>
  </StationDialog>;
}

function ConfirmReturn({ people, draft, slug, close, saved }: {
  people: StationReturns["receivers"]; draft: Draft; slug: string; close: () => void; saved: (id: string) => void;
}) {
  const [employee, setEmployee] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const title = draft.kind === "return" ? "Confirm return" : "Confirm checking decision";
  async function submit() {
    setPending(true);
    setError("");
    try {
      const result = await saveDeviceReturn(slug, employee, pin, draft);
      if (result.id) saved(result.id);
      else {
        setError(result.error ?? "Could not confirm the save.");
        setUncertain(uncertain || !!result.uncertain);
      }
    } catch {
      setError("Could not confirm the save. Try again here using the same details.");
      setUncertain(true);
    } finally {
      setPending(false);
      setPin("");
    }
  }
  return <StationDialog title={title} onDismiss={pending || uncertain ? undefined : close}>
    <form className="space-y-4" onSubmit={(event) => {
      event.preventDefault();
      if (employee && pin.length === 6 && !pending) void submit();
    }} onKeyDown={(event) => {
      if (!employee || pending || event.ctrlKey || event.altKey || event.metaKey) return;
      if (/^\d$/.test(event.key) || event.key === "Backspace") {
        event.preventDefault();
        setPin((current) => event.key === "Backspace" ? current.slice(0, -1) : (current + event.key).slice(0, 6));
      }
    }}>
      <fieldset className="space-y-4" disabled={pending}>
        <legend className="font-semibold">{draft.kind === "return" ? "Who received the return?" : "Who checked the goods?"}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {people.map((person) => <button type="button" key={person.id} className={stationSecondary + " aria-pressed:border-current aria-pressed:bg-[var(--hq-soft)]"}
            disabled={uncertain} aria-pressed={employee === person.id} onClick={() => { setEmployee(person.id); setPin(""); setError(""); }}>
            {person.name}
          </button>)}
        </div>
        {employee && <div className="mx-auto max-w-sm space-y-3">
          <div tabIndex={0} className="rounded-lg border border-border p-3 text-center" aria-label={`Personal PIN, ${pin.length} of 6 digits entered`}>
            <p>Enter your six-digit PIN</p>
            <output className="font-mono text-2xl tracking-widest" aria-hidden="true">{Array.from({ length: 6 }, (_, index) => index < pin.length ? "●" : "○").join("")}</output>
          </div>
          <DigitKeys pin value={pin} onChange={setPin} />
        </div>}
      </fieldset>
      {error && <p role="alert" className="text-red-700 dark:text-red-300">{error}</p>}
      <button className={stationPrimary + " w-full"} disabled={pending || !employee || pin.length !== 6}>{pending ? "Saving…" : title}</button>
    </form>
  </StationDialog>;
}

export function DeviceReturns({ kind, slug, data, onHome }: {
  kind: "return" | "checking"; slug: string; data: StationReturns; onHome: () => void;
}) {
  const router = useRouter();
  const checking = kind === "checking";
  const title = checking ? "For Checking" : "Return Stock";
  const [releases, setReleases] = useState<ReturnRelease[]>([]);
  const [release, setRelease] = useState<(StockReturnDetails & { id: string })>();
  const [held, setHeld] = useState<HeldReturn>();
  const [query, setQuery] = useState("");
  const [reason, setReason] = useState("");
  const [amounts, setAmounts] = useState<Record<string,string>>({});
  const [keyboard, setKeyboard] = useState<"search" | "reason">();
  const [quantity, setQuantity] = useState<QuantityTarget>();
  const [draft, setDraft] = useState<Draft>();
  const [receipt, setReceipt] = useState("");
  const [loading, setLoading] = useState(!checking);
  const [error, setError] = useState("");

  const search = useCallback(async (value: string, id?: string) => {
    setLoading(true);
    setError("");
    try {
      const result = await findDeviceReleases(slug, value, id);
      if (!result) setError("Return Stock is unavailable on this device. Check Device setup.");
      else if ("releases" in result) setReleases(result.releases);
      else if (id && result.detail) setRelease({ ...result.detail, id });
      else setError("This release is no longer available.");
    } catch { setError("Could not load releases. Try again."); }
    finally { setLoading(false); }
  }, [slug]);

  useEffect(() => { if (!checking) void search(""); }, [checking, search]);

  function backToList() {
    setRelease(undefined);
    setHeld(undefined);
    setReason("");
    setAmounts({});
    setReceipt("");
    setError("");
    if (checking) router.refresh();
    else void search(query);
  }

  const amount = (key: string) => parseQuantity(amounts[key] ?? "");
  const valid = (value: number, whole: boolean) => Number.isFinite(value) && (!whole || Number.isInteger(value));
  const unitsFit = (first: number, second: number, max: number) => Math.round((first + second) * 1000) <= Math.round(max * 1000);
  const lines = (release?.lines ?? []).filter((line) => line.remaining > 0);
  const hasQuantity = held ? amount("restock") + amount("off") > 0
    : lines.some(({ product }) => amount(product + "/restock") + amount(product + "/hold") > 0);
  const quantitiesFit = held
    ? valid(amount("restock"), held.whole) && valid(amount("off"), held.whole) && unitsFit(amount("restock"), amount("off"), held.pending)
    : lines.every(({ product, whole, remaining }) => {
      const restock = amount(product + "/restock"), hold = amount(product + "/hold");
      return valid(restock, whole) && valid(hold, whole) && unitsFit(restock, hold, remaining);
    });
  const grams = (product: string, kind: "restock" | "hold") => parseNetKg(amounts[product + "/" + kind + "-kg"] ?? "");
  const missingWeight = lines.some(({ product, weightMode }) => weightMode === "variable" &&
    (["restock", "hold"] as const).some((kind) => amount(product + "/" + kind) > 0 && (grams(product, kind) ?? 0) <= 0));

  function review() {
    const payload = { id: crypto.randomUUID(), reason: reason.trim() };
    if (held) setDraft({ ...payload, kind: "checking", receipt: held.receipt, product: held.product, restocked: amount("restock"), writtenOff: amount("off") });
    if (release) setDraft({ ...payload, kind: "return", release: release.id, lines: lines.map(({ product, weightMode }) => {
      const restocked = amount(product + "/restock"), held = amount(product + "/hold");
      return { product, restocked, held,
        ...(weightMode === "variable" && restocked > 0 ? { restocked_weight_g: grams(product, "restock") ?? undefined } : {}),
        ...(weightMode === "variable" && held > 0 ? { held_weight_g: grams(product, "hold") ?? undefined } : {}),
      };
    }).filter((line) => line.restocked || line.held) });
  }

  function quantityField(target: QuantityTarget) {
    return <button type="button" className={stationSecondary + " flex min-h-14 w-full items-center justify-between gap-3 text-left"}
      aria-label={`${target.label}, ${amounts[target.key] || "0"} ${target.unit}`} onClick={() => setQuantity(target)}>
      <span>{target.label}</span><strong className="shrink-0 text-lg tabular-nums">{amounts[target.key] || "0"} {target.unit}</strong>
    </button>;
  }

  return <main className="mx-auto max-w-5xl space-y-5 p-5 sm:p-8">
    <header className="flex flex-wrap items-center gap-4 border-b border-border pb-2.5">
      <button type="button" className={stationSecondary} onClick={onHome}>← Home</button>
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
    </header>
    {receipt ? <section className={panel} role="status">
      <h2 className="text-2xl font-semibold">{checking ? "Decision saved" : "Return recorded"}</h2>
      <p>Reference {reference(receipt)}</p>
      <button className={stationPrimary} onClick={onHome}>Back to Home</button>{" "}
      <button className={stationSecondary} onClick={backToList}>{checking ? "Back to For Checking" : "Record another return"}</button>
    </section> : !release && !held ? <section className={panel}>
      {checking ? <h2 className="text-xl font-semibold">Goods waiting for a decision</h2> : <>
        <h2 className="text-xl font-semibold">Choose the original release</h2>
        <form className="flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); void search(query); }}>
          <input className={stationControl + " min-w-44 flex-1"} aria-label="Find a release" value={query}
            onChange={(event) => setQuery(event.target.value)} placeholder="Release reference or destination" />
          <button type="button" className={stationSecondary} onClick={() => setKeyboard("search")}>Keyboard</button>
          <button className={stationPrimary} disabled={loading}>Search</button>
        </form>
      </>}
      {error && <p role="alert">{error}</p>}
      {loading ? <p role="status">Loading releases…</p> : <div className="grid gap-2 sm:grid-cols-2">
        {checking ? data.queue.map((item) => <button type="button" key={item.receipt + item.product}
          className={stationSecondary + " flex flex-col items-start gap-1 text-left"} onClick={() => setHeld(item)}>
          <strong>{item.name}</strong><span>{number.format(item.pending)} {item.unit} pending · {item.destination}</span>
          <span className="text-sm">Release {reference(item.release)} · {date.format(new Date(item.at))}</span>
        </button>) : releases.map((item) => <button type="button" key={item.id}
          className={stationSecondary + " flex flex-col items-start gap-1 text-left"} onClick={() => void search(query,item.id)}>
          <strong>{item.destination}</strong><span>Release {reference(item.id)} · {date.format(new Date(item.at))}</span>
        </button>)}
        {checking && !data.queue.length && <p role="status">No goods waiting for checking.</p>}
        {!checking && !releases.length && !error && <p role="status">No matching releases with stock left to return.</p>}
      </div>}
    </section> : <section className={panel}>
      <button className={stationSecondary} type="button" onClick={backToList}>{checking ? "Back to goods" : "Back to releases"}</button>
      {!lines.length && !held ? <p role="status">All items on this release have already been returned.</p> : <>
        {held ? <>
          <h2 className="text-2xl font-semibold">{held.name}</h2>
          <p>From {held.destination} · Release {reference(held.release)} · Return {reference(held.receipt)}</p>
          <p className="break-words">Return reason · {held.reason}</p>
          <p className="font-semibold">{number.format(held.pending)} {held.unit} pending</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {quantityField({ key: "restock", label: "Restock", unit: held.unit, whole: held.whole, max: held.pending })}
            {quantityField({ key: "off", label: "Write off", unit: held.unit, whole: held.whole, max: held.pending })}
          </div>
          <p role="status" className="text-sm">{number.format(held.pending - (quantitiesFit ? Math.round((amount("restock") + amount("off")) * 1000) / 1000 : 0))} {held.unit} will stay pending.</p>
        </> : release && <>
          <h2 className="text-2xl font-semibold">{release.destination} → {release.branch}</h2>
          <p>Release {reference(release.id)}. Enter what came back.</p>
          {lines.map((line) => <div key={line.product} className="space-y-2 border-t border-border pt-3">
            <p className="text-lg font-semibold">{line.name}</p>
            <p className="text-sm">Sent {line.display} · {number.format(line.remaining)} {line.unit} can still be returned</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {quantityField({ key: line.product + "/restock", label: "Restock", unit: line.unit, whole: line.whole, max: line.remaining })}
              {quantityField({ key: line.product + "/hold", label: "Damaged / Needs checking", unit: line.unit, whole: line.whole, max: line.remaining })}
            </div>
            {line.weightMode === "fixed" && line.fixedWeightG != null && <p className="text-sm">
              Saved release weight {formatNetKg(line.fixedWeightG)} per box
            </p>}
            {line.weightMode === "variable" && <div className="grid gap-2 sm:grid-cols-2">
              {amount(line.product + "/restock") > 0 && quantityField({
                key: line.product + "/restock-kg", label: "Restock net weight", unit: "kg", whole: false, max: 9_999_999.999 })}
              {amount(line.product + "/hold") > 0 && quantityField({
                key: line.product + "/hold-kg", label: "For checking net weight", unit: "kg", whole: false, max: 9_999_999.999 })}
            </div>}
          </div>)}
        </>}
        {!quantitiesFit && <p role="alert">The two quantities together must fit the amount available above.</p>}
        {missingWeight && <p role="status">Enter the actual net kg for each returned portion.</p>}
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-44 flex-1 font-medium">Reason
            <input className={stationControl} maxLength={240} value={reason} onChange={(event) => setReason(event.target.value)} />
          </label>
          <button type="button" className={stationSecondary} onClick={() => setKeyboard("reason")}>Keyboard</button>
        </div>
        <button type="button" className={stationPrimary} disabled={!hasQuantity || !quantitiesFit || missingWeight || !reason.trim()} onClick={review}>
          {checking ? "Save decision" : "Record return"}
        </button>
      </>}
    </section>}
    {keyboard && <StationNameKeyboard label={keyboard === "search" ? "Find a release" : "Enter a reason"}
      inputLabel={keyboard === "search" ? "Release reference or destination" : "Reason"} actionLabel={keyboard === "search" ? "Search" : "Use reason"}
      initial={keyboard === "search" ? query : reason} onDismiss={() => setKeyboard(undefined)}
      onSave={(value) => { if (keyboard === "search") { setQuery(value); void search(value); } else setReason(value); setKeyboard(undefined); }} />}
    {quantity && <QuantityDialog target={quantity} initial={amounts[quantity.key] ?? ""} close={() => setQuantity(undefined)}
      apply={(value) => { setAmounts((current) => ({ ...current, [quantity.key]: value })); setQuantity(undefined); }} />}
    {draft && <ConfirmReturn people={checking ? data.checkers : data.receivers} draft={draft} slug={slug}
      close={() => setDraft(undefined)} saved={(id) => { setDraft(undefined); setReceipt(id); }} />}
  </main>;
}
