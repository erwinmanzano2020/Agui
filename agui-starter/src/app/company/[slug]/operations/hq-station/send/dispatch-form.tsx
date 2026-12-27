"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { PickerLayout } from "@/lib/operations-picker-layout.types";
import Link from "next/link";
import { StationNameKeyboard } from "../../station-input";
import { ProductPicker } from "../../product-picker";
import { StationFrame } from "../../station-frame";
import styles from "../../station-frame.module.css";
import { StationDialog, stationControl, stationPrimary, stationSecondary } from "../../station-dialog";
import { postingStockLine } from "../../quantity-format";
import { SelectedStock, StationQuantity, type StockLine } from "../../station-quantity";
import { StationReceipt, StationReleaseLines, StationReviewLines } from "../../station-summary";
import type { HQDispatch, PickerProduct } from "../../types";
import { addDestination, releaseStock, type HQHandoff, type ReleaseReceipt, type ReleaseRequest } from "./actions";
import { DispatchChoices } from "./dispatch-choices";
import { DispatchFieldLegend, DispatchIcon } from "./dispatch-icon";
import { confirmDeviceRelease } from "@/app/hq-device/[slug]/actions";

const panel = "min-w-0 space-y-4 rounded-xl border border-border bg-card p-5 shadow-sm";
const dispatchChoice = stationSecondary + " hq-choice relative min-h-16 min-w-0 wrap-anywhere px-7 text-lg font-semibold";
const blankHandoff = { mode: "" as "" | HQHandoff["handoff_mode"], name: "", staffId: "" };

export function DispatchForm({ slug, data, startInHistory, device, layout, progress }: {
  progress?: Record<string, import("@/lib/db.types").PlanningWeights | null>;
  slug: string; data: HQDispatch; startInHistory: boolean;
  layout?: PickerLayout;
  device?: { home: string; dispatchers: { id: string; name: string }[]; onHome: () => void };
}) {
  const [branch, setBranch] = useState(data.branches.length === 1 ? data.branches[0].id : "");
  const [sourceChoice, setSourceChoice] = useState(branch);
  const [destination, setDestination] = useState("");
  const [preparedBy, setPreparedBy] = useState("");
  const [checkedBy, setCheckedBy] = useState("");
  const [additional, setAdditional] = useState<HQDispatch["destinations"]>([]);
  const [setup, setSetup] = useState(!startInHistory && data.branches.length > 1);
  const [configured, setConfigured] = useState(!startInHistory && data.branches.length === 1);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [options, setOptions] = useState<PickerProduct[] | null>(null);
  const [query, setQuery] = useState("");
  const [lines, setLines] = useState<StockLine[]>([]);
  const [requestId, setRequestId] = useState("");
  const [handoff, setHandoff] = useState(blankHandoff);
  const [submitted, setSubmitted] = useState<ReleaseRequest | null>(null);
  const [released, setReleased] = useState<ReleaseReceipt | null>(null);
  const [nameKeyboard, setNameKeyboard] = useState(false);
  const [pinDialog, setPinDialog] = useState(false);
  const [error, setError] = useState("");
  const [errorProduct, setErrorProduct] = useState("");
  const [pending, setPending] = useState(false);
  const [pin, setPin] = useState("");
  const locked = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);

  const root = `/company/${slug}/operations`;
  const destinations = data.destinations.concat(additional.filter((extra) => !data.destinations.some((item) => item.id === extra.id)));
  const onHand = new Map(data.balances.filter((item) => item.branch_id === branch).map((item) => [item.house_item_id, item]));
  const hasStock = data.products.some((item) => (onHand.get(item.id)?.quantity ?? 0) > 0);
  const selected = new Set(lines.map((line) => line.product.id));
  const branchName = data.branches.find((item) => item.id === branch)?.name;
  const destinationName = destinations.find((item) => item.id === destination)?.name;
  const preparers = data.people.map(({ id, name, code }) => ({
    id, name: id === "self" ? (name.includes("@") ? "You" : name + " (you)") : name,
    detail: id === "self" ? undefined : code || undefined,
  }));
  const releasers = device?.dispatchers ?? preparers;
  function personName(id: string) {
    const name = data.people.find((person) => person.id === id)?.name;
    return id === "self" && name?.includes("@") ? "You" : name;
  }
  const preparerName = personName(preparedBy);
  const releaserName = device ? device.dispatchers.find((item) => item.id === checkedBy)?.name : personName(checkedBy);
  const handoffName = handoff.name.trim();
  const releaseHint = !destinationName ? "Choose a destination."
    : !preparerName ? "Choose who prepared the stock."
    : !releaserName ? (device ? "Choose who will release the stock." : "Choose who checked the stock.")
    : !handoff.mode ? "Choose delivery or pickup."
    : !handoffName ? (handoff.mode === "delivery" ? "Choose who will deliver." : "Enter the pickup name.") : "";


  useEffect(() => { if (requestId) heading.current?.focus(); }, [requestId, released]);
  useEffect(() => {
    if (!device && window.location.hash === "#release-history") { setSetup(false); setConfigured(false); }
  }, [device]);

  async function saveDestination(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked.current) return;
    locked.current = true;
    setPending(true);
    setError("");
    try {
      const result = await addDestination(slug, name);
      if ("error" in result) setError(result.error);
      else {
        setAdditional((current) => current.concat(result));
        setDestination(result.id);
        setAdding(false);
        setName("");
      }
    } catch {
      setError("We could not confirm the destination. Check the list before trying again.");
    } finally {
      locked.current = false;
      setPending(false);
    }
  }

  const sources = data.branches.map((item) => ({
    ...item,
    stocked: data.balances.some((balance) => balance.branch_id === item.id && balance.quantity > 0 &&
      data.products.some((product) => product.id === balance.house_item_id)),
  }));
  const sourceAvailable = sources.some((item) => item.id === sourceChoice && item.stocked);
  function startDispatch() {
    if (sources.length === 1) setConfigured(true);
    else { setSourceChoice(branch); setSetup(true); }
  }

  function addLine(line: StockLine) {
    if (!selected.has(line.product.id) && lines.length >= 50) {
      setError("A dispatch can hold up to 50 products.");
      setOptions(null);
      return;
    }
    setLines((current) => selected.has(line.product.id)
      ? current.map((item) => item.product.id === line.product.id ? line : item)
      : current.concat(line));
    setOptions(null);
    setError("");
    setErrorProduct("");
  }

  async function release(confirmPin = false) {
    if (locked.current) return;
    if (!submitted && releaseHint) {
      setError(releaseHint);
      return;
    }
    if (device && !confirmPin) {
      setError("");
      setPinDialog(true);
      return;
    }
    if (device && !/^[0-9]{6}$/.test(pin)) {
      setError("Enter your six-digit PIN.");
      return;
    }
    const request: ReleaseRequest = submitted ?? {
      id: requestId, branch, destination,
      lines: lines.map(postingStockLine),
      handoff: { prepared_by: preparedBy, checked_by: checkedBy, handoff_mode: handoff.mode as HQHandoff["handoff_mode"], handoff_to: handoffName },
    };
    locked.current = true;
    setPending(true);
    setError("");
    try {
      const result = device
        ? await confirmDeviceRelease(slug, checkedBy, pin, request)
        : await releaseStock(slug, request);
      if ("error" in result) {
        setError(result.error);
        setErrorProduct(result.product ?? "");
        setSubmitted(result.retry || (device && submitted) ? request : null);
        if (result.product && !result.retry && !(device && submitted)) { setPinDialog(false); setRequestId(""); }
      } else {
        setSubmitted(request);
        setPinDialog(false);
        setReleased(result);
      }
    } catch {
      setSubmitted(request);
      setError("We could not confirm the release. Try saving again.");
    } finally {
      locked.current = false;
      setPending(false);
      setPin("");
    }
  }

  const home = device?.home ?? `${root}/hq-station`;
  const route = branchName && destinationName ? `${branchName} → ${destinationName}` : undefined;
  const summary = `Prepared by ${preparerName ?? ""}`;
  const goHome = device ? () => { if (!locked.current && (!submitted || released)) device.onHome(); } : undefined;
  if (released) return <StationReceipt heading={heading} title="Stock released" reference={released.id} home={home} onHome={goHome}
    releaseDetails={{
      route: branchName ? `${branchName} → ${released.destination}` : released.destination,
      releasedAt: released.released_at,
      careOf: submitted?.handoff.handoff_to ?? handoff.name.trim(),
    }}>
    <StationReleaseLines lines={lines} />
    <div>
      {preparedBy === checkedBy ? <p>Prepared &amp; checked by {releaserName}</p> : <>
        <p>{summary}</p>
        <p>Checked by {releaserName}</p>
      </>}
    </div>
  </StationReceipt>;

  if (requestId) return <><StationFrame className={styles.dispatchReview} home={home} onHome={goHome} title="Review dispatch" toolbar={{}}>
    <div className={styles.review + " " + styles.reviewSplit} data-long={lines.length > 7}>
      <section className={styles.panel} aria-label="Review outgoing stock">
        <div className={styles.draftContext}>
          <div>
            <p className={styles.draftRoute}>{route ?? `From ${branchName}`}</p>
            {!route && <p className="text-sm text-muted-foreground">Choose a destination in Release details.</p>}
          </div>
        </div>
        <div className="flex items-center justify-between gap-3">
          <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold">Items to release</h2>
          <span className="shrink-0 text-sm">{lines.length} {lines.length === 1 ? "item" : "items"}</span>
        </div>
        <div className={styles.list} tabIndex={0} role="region" aria-label="Items and quantities">
          <StationReviewLines lines={lines} columns />
        </div>
        {!submitted && <div className={styles.reviewEdit}>
          <button type="button" className={stationSecondary} disabled={pending}
            onClick={() => { setRequestId(""); setError(""); setPin(""); }}>Edit items</button>
        </div>}
      </section>
      <section className={styles.panel} aria-labelledby="dispatch-confirm">
        <h2 id="dispatch-confirm" className="text-lg font-semibold">Release details</h2>
        <div className={styles.list}>
          <fieldset disabled={pending || submitted !== null} className="space-y-4">
            <DispatchChoices label="Send to" icon="destination" popupTitle="Where are you sending the stock?"
              placeholder="Choose destination" options={destinations} value={destination}
              onChange={(id) => { setDestination(id); setError(""); }}
              emptyMessage={device ? "Ask the owner to add a destination." : "Add a destination to continue."} />
            {!device && <button type="button" className={stationSecondary} onClick={() => { setAdding(true); setError(""); }}>
              Add destination
            </button>}
            <DispatchChoices label="Prepared by" icon="prepare" popupTitle="Who prepared the stock?"
              placeholder="Choose preparer" options={preparers} value={preparedBy}
              onChange={(id) => { setPreparedBy(id); setError(""); }}
              emptyMessage="No staff available to prepare this dispatch." />
            <DispatchChoices label={device ? "Checked and released by" : "Checked by"} icon="release"
              popupTitle={device ? "Who checked and will release?" : "Who checked the stock?"}
              placeholder={device ? "Choose releaser" : "Choose checker"} options={releasers} value={checkedBy}
              onChange={(id) => { setCheckedBy(id); setPin(""); setError(""); }}
              emptyMessage="No staff available to check this dispatch." />
            <fieldset className="space-y-2">
              <DispatchFieldLegend name="route" label="How will the stock get there?" />
              <div className="grid grid-cols-2 gap-2">
                {([{ value: "delivery", label: "Delivery" }, { value: "pickup", label: "Pickup" }] as const).map((mode) =>
                  <label key={mode.value} className={styles.handoffChoice}>
                    <input type="radio" name="dispatch-handoff" checked={handoff.mode === mode.value}
                      onChange={() => { setHandoff({ ...handoff, mode: mode.value, name: "", staffId: "" }); setError(""); }} />
                    <DispatchIcon name={mode.value} />{mode.label}
                  </label>)}
              </div>
            </fieldset>
            {handoff.mode && <fieldset className="space-y-2">
              <DispatchFieldLegend name="person" label={handoff.mode === "delivery" ? "Who is delivering?" : "Who is picking up?"} />
              <div className="grid grid-cols-2 gap-2">
                {handoff.mode === "delivery" && data.people.filter((person) => person.id !== "self").map((person) =>
                  <button key={person.id} type="button" aria-pressed={handoff.staffId === person.id}
                    className={dispatchChoice} onClick={() => {
                      setHandoff({ ...handoff, staffId: person.id, name: person.name }); setError("");
                    }}>{person.name}</button>)}
                <button type="button" className={dispatchChoice} aria-pressed={!handoff.staffId && !!handoff.name}
                  onClick={() => setNameKeyboard(true)}>
                  {!handoff.staffId && handoff.name ? `${handoff.name} · Edit` : handoff.mode === "delivery" ? "Other person" : "Enter pickup name"}
                </button>
              </div>
            </fieldset>}
          </fieldset>
        </div>
        <div className={styles.draftFooter}>
          {error && !pinDialog && !adding && <p role="alert" className="mb-2 text-sm text-red-700 dark:text-red-300">{error}</p>}
          {!submitted && (releaseHint || device) && <p id="dispatch-release-hint" role="status" className="mb-2 text-sm text-muted-foreground">
            {releaseHint || "Enter your PIN after tapping Release stock."}
          </p>}
          <button type="button" className={stationPrimary + " w-full"} disabled={pending || (!submitted && !!releaseHint)}
            aria-describedby={!submitted && (releaseHint || device) ? "dispatch-release-hint" : undefined}
            onClick={() => void release()}>
            {pending ? "Releasing…" : submitted ? "Try release again" : "Release stock"}
          </button>
        </div>
      </section>
    </div>
  </StationFrame>
  {adding && <StationDialog title="Add destination" onDismiss={pending ? undefined : () => { setAdding(false); setError(""); }}>
    <form onSubmit={saveDestination} className="space-y-4">
      <label className="block space-y-1 font-medium">
        <span>Destination name</span>
        <input className={stationControl} maxLength={120} value={name} required disabled={pending}
          onChange={(event) => setName(event.target.value)} />
      </label>
      <p className="text-sm">Receiving mode · Record only</p>
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={stationSecondary} disabled={pending}
          onClick={() => { setAdding(false); setError(""); }}>Back to dispatch</button>
        <button className={stationPrimary} disabled={pending}>{pending ? "Saving…" : "Save destination"}</button>
      </div>
    </form>
  </StationDialog>}
  {nameKeyboard && <StationNameKeyboard label={handoff.mode === "delivery" ? "Who is delivering?" : "Who is picking up?"}
    initial={handoff.staffId ? "" : handoff.name} onDismiss={() => setNameKeyboard(false)}
    onSave={(value) => { setHandoff({ ...handoff, staffId: "", name: value }); setNameKeyboard(false); setError(""); }} />}
  {pinDialog && <StationDialog title="Confirm release" subtitle={`${releaserName} · ${route}`}
    onDismiss={pending ? undefined : () => { setPinDialog(false); setPin(""); setError(""); }}>
    <form className="mx-auto max-w-sm space-y-3" onSubmit={(event) => { event.preventDefault(); void release(true); }}
      onKeyDown={(event) => {
        if (pending || event.ctrlKey || event.metaKey || event.altKey) return;
        if (/^[0-9]$/.test(event.key) || event.key === "Backspace") {
          event.preventDefault();
          setPin((value) => event.key === "Backspace" ? value.slice(0, -1) : (value + event.key).slice(0, 6));
        }
      }}>
      <div tabIndex={0} data-dialog-initial-focus className="space-y-1 rounded-lg border border-border p-3 text-center"
        aria-label={`Personal PIN, ${pin.length} of 6 digits entered`}>
        <p>Enter your six-digit PIN</p>
        <output className="font-mono text-2xl tracking-widest" aria-hidden="true">{Array.from({length: 6}, (_, i) => i < pin.length ? "●" : "○").join("")}</output>
      </div>
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
      <div className="hq-quantity-keys" role="group" aria-label="PIN keypad">
        {["1","2","3","4","5","6","7","8","9","Clear","0","Backspace"].map((key) => <button key={key} type="button"
          className={stationSecondary + " min-h-12 text-lg font-semibold"}
          aria-label={key === "Backspace" ? "Delete last digit" : undefined}
          disabled={pending || (/^[0-9]$/.test(key) ? pin.length === 6 : !pin)}
          onClick={() => setPin((value) => key === "Clear" ? "" : key === "Backspace" ? value.slice(0, -1) : (value + key).slice(0, 6))}>
          {key === "Backspace" ? "⌫" : key}</button>)}
      </div>
      <button className={stationPrimary + " w-full"} disabled={pending || pin.length !== 6}>
        {pending ? "Releasing…" : "Confirm release"}
      </button>
    </form>
  </StationDialog>}
  </>;

  const receiveStock = device ? <button type="button" className={stationSecondary} onClick={goHome}>Back to Home</button> :
    <Link href={`${root}/staff-station`} className={stationPrimary + " inline-flex items-center !text-[color:hsl(var(--bg-hsl))]"}>Receive stock</Link>;
  const noStock = branchName && !hasStock;

  if (data.branches.length === 1 && noStock && !startInHistory && !configured) {
    return <section className={panel}>
      <h2 className="text-lg font-semibold">No stock to send from {branchName}.</h2>
      <div>{receiveStock}</div>
    </section>;
  }

  return <>
    {!configured && !setup && <button type="button" className={stationPrimary} onClick={startDispatch}>Prepare a dispatch</button>}
    {setup && <StationDialog title="Choose a source branch" onDismiss={configured || startInHistory ? () => setSetup(false) : undefined}>
      <fieldset className="space-y-2">
        <legend className="sr-only">Send from</legend>
        <div className="grid grid-cols-2 gap-2">
          {sources.map((item) => <button key={item.id} type="button" aria-pressed={sourceChoice === item.id}
            className={dispatchChoice} onClick={() => setSourceChoice(item.id)}>
            {item.name}{!item.stocked && <span className="block text-sm font-normal">No stock available</span>}
          </button>)}
        </div>
      </fieldset>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        {!configured && <Link href={home} className={stationSecondary + " inline-flex items-center !text-inherit"}>Back to Inventory Control Center</Link>}
        <button type="button" className={stationPrimary} disabled={!sourceAvailable}
          onClick={() => { setBranch(sourceChoice); setConfigured(true); setSetup(false); setError(""); setErrorProduct(""); }}>Choose items</button>
      </div>
    </StationDialog>}
    {configured && <ProductPicker products={hasStock ? data.products : []} lines={lines} stock={onHand}
      query={query} setQuery={setQuery} onSelect={setOptions} compact={{
        workspace: slug, layout, headingId: "send-picker",
        frame: { home, onHome: goHome, title: "Send stock" },
        emptyPicker: !hasStock && <><p>No stock to send from {branchName}.</p>{receiveStock}</>,
        receipt: <section className={styles.panel + " " + styles.selected} aria-labelledby="selected-stock">
          <SelectedStock lines={lines}
            context={!device && sources.length > 1 ? {
              title: `From ${branchName}`,
              change: { label: "Change source branch", onClick: startDispatch },
            } : undefined}
            quantityOpen={Boolean(options)} onReview={() => { setError(""); setErrorProduct(""); setRequestId(crypto.randomUUID()); }} error={error} errorProduct={errorProduct}
            onEdit={(product) => setOptions([product])}
            onRemove={(id) => { setLines((current) => current.filter((line) => line.product.id !== id)); setError(""); setErrorProduct(""); }} />
        </section>,
      }} />}
    {configured && options && <StationQuantity options={options.map((option) => {
      const current = progress?.[branch]?.[option.id];
      if (!current || !option.boxWeight) return option;
      return { ...option, boxWeight: { ...option.boxWeight, pending_boxes: current.pendingBoxes,
        known_g: Math.round((current.knownKg ?? 0) * 1000) } };
    })} initial={lines} captureWeight stock={onHand}
      onAdd={addLine} onDismiss={() => setOptions(null)} />}
  </>;
}
