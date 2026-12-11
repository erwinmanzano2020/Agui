"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { ProductPicker } from "../../product-picker";
import { StationFrame } from "../../station-frame";
import styles from "../../station-frame.module.css";
import { StationDialog, stationControl, stationPrimary, stationSecondary } from "../../station-dialog";
import { SelectedStock, StationQuantity, type StockLine } from "../../station-quantity";
import { StationReceipt, StationReviewHeading, StationReviewLines } from "../../station-summary";
import type { HQDispatch, PickerProduct } from "../../types";
import { addDestination, releaseStock, type HQHandoff, type ReleaseRequest } from "./actions";
import { confirmDeviceRelease } from "@/app/hq-device/[slug]/actions";

const panel = "min-w-0 space-y-4 rounded-xl border border-border bg-card p-5 shadow-sm";
const dispatchChoice = stationSecondary + " hq-choice relative min-h-16 min-w-0 wrap-anywhere px-7 text-lg font-semibold";
const blankHandoff = { checkedBy: "", mode: "" as "" | HQHandoff["handoff_mode"], name: "" };

function PeopleOptions({ people }: { people: HQDispatch["people"] }) {
  return people.map((person) => <option key={person.id} value={person.id}>
    {person.id === "self" && person.name.includes("@") ? "You" : person.name}
    {person.id === "self" && !person.name.includes("@") ? " (you)" : person.code ? ` · ${person.code}` : ""}
  </option>);
}

export function DispatchForm({ slug, data, startInHistory, device }: {
  slug: string; data: HQDispatch; startInHistory: boolean;
  device?: { home: string; dispatchers: { id: string; name: string }[]; onHome: () => void };
}) {
  const [branch, setBranch] = useState(data.branches.length === 1 ? data.branches[0].id : "");
  const [destination, setDestination] = useState("");
  const [preparedBy, setPreparedBy] = useState(device ? "" : "self");
  const [releasingBy, setReleasingBy] = useState("");
  const [additional, setAdditional] = useState<HQDispatch["destinations"]>([]);
  const [setup, setSetup] = useState(!startInHistory);
  const [configured, setConfigured] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [options, setOptions] = useState<PickerProduct[] | null>(null);
  const [query, setQuery] = useState("");
  const [lines, setLines] = useState<StockLine[]>([]);
  const [requestId, setRequestId] = useState("");
  const [handoff, setHandoff] = useState(blankHandoff);
  const [submitted, setSubmitted] = useState<ReleaseRequest | null>(null);
  const [released, setReleased] = useState("");
  const [error, setError] = useState("");
  const [errorProduct, setErrorProduct] = useState("");
  const [pending, setPending] = useState(false);
  const [pin, setPin] = useState("");
  const locked = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const [previousSetup, setPreviousSetup] = useState<{ branch: string; destination: string; preparedBy: string } | null>(null);

  const root = `/company/${slug}/operations`;
  const destinations = data.destinations.concat(additional.filter((extra) => !data.destinations.some((item) => item.id === extra.id)));
  const onHand = new Map(data.balances.filter((item) => item.branch_id === branch).map((item) => [item.house_item_id, item]));
  const hasStock = data.products.some((item) => (onHand.get(item.id)?.quantity ?? 0) > 0);
  const selected = new Set(lines.map((line) => line.product.id));
  const branchName = data.branches.find((item) => item.id === branch)?.name;
  const destinationName = destinations.find((item) => item.id === destination)?.name;
  const personName = (id: string) => {
    const name = data.people.find((person) => person.id === id)?.name;
    return id === "self" && name?.includes("@") ? "You" : name;
  };
  const checkedBy = device ? releasingBy : handoff.checkedBy === "prepared" ? preparedBy : handoff.checkedBy;


  useEffect(() => { if (requestId) heading.current?.focus(); }, [requestId, released]);
  useEffect(() => {
    if (window.location.hash === "#release-history") setSetup(false);
  }, []);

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

  function continueToItems(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!branchName || !hasStock || !destinationName || !personName(preparedBy)) {
      setError(!branchName ? "Choose the source branch." : !destinationName ? "Choose a destination." : "Choose who prepared the stock.");
      return;
    }
    setError("");
    setConfigured(true);
    setPreviousSetup(null);
    setSetup(false);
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

  async function release(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked.current) return;
    const handoffName = handoff.name.trim();
    if (!submitted && (!personName(checkedBy) || !handoff.mode || !handoffName)) {
      setError(!personName(checkedBy) ? "Choose who checked the stock." : !handoff.mode ? "Choose delivery or pickup." : "Enter the name of the person handling delivery or pickup.");
      return;
    }
    if (device && !/^[0-9]{6}$/.test(pin)) {
      setError("Enter your six-digit PIN.");
      return;
    }
    const request: ReleaseRequest = submitted ?? {
      id: requestId, branch, destination,
      lines: lines.map(({ product, entries }) => ({ product: product.id, entries })),
      handoff: { prepared_by: preparedBy, checked_by: checkedBy, handoff_mode: handoff.mode as HQHandoff["handoff_mode"], handoff_to: handoffName },
    };
    locked.current = true;
    setPending(true);
    setError("");
    try {
      const result = device
        ? await confirmDeviceRelease(slug, releasingBy, pin, request)
        : await releaseStock(slug, request);
      if ("error" in result) {
        setError(result.error);
        setErrorProduct(result.product ?? "");
        setSubmitted(result.retry || (device && submitted) ? request : null);
        if (result.product && !result.retry && !(device && submitted)) setRequestId("");
      } else {
        setSubmitted(request);
        setReleased(result.id);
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
  const summary = `Prepared by ${personName(preparedBy) ?? ""}`;
  const goHome = device ? () => { if (!locked.current && (!submitted || released)) device.onHome(); } : undefined;
  if (released) return <StationReceipt heading={heading} title="Stock released" reference={released} home={home} onHome={goHome}
    next={!device && <button type="button" className={stationSecondary} onClick={() => {
      setRequestId(""); setReleased(""); setSubmitted(null); setDestination(""); setPreparedBy("self");
      setBranch(data.branches.length === 1 ? data.branches[0].id : "");
      setLines([]); setHandoff(blankHandoff); setConfigured(false); setSetup(true);
      setOptions(null); setQuery("");
    }}>Bagong padala</button>}>
    <p>{summary}</p>
    <StationReviewLines lines={lines} />
    <p>Checked by {personName(checkedBy)} · {handoff.mode === "delivery" ? "Delivery" : "Pickup"} · {handoff.name.trim()}</p>
  </StationReceipt>;

  if (requestId) return <StationFrame home={home} onHome={goHome} title="Send stock" route={route} summary={summary}
    actions={<>
      {!submitted && <button type="button" className={stationSecondary} disabled={pending}
        onClick={() => { setRequestId(""); setError(""); setPin(""); }}>Edit dispatch</button>}
      <button type="submit" form="dispatch-final-check" className={stationPrimary} disabled={pending}>
        {pending ? "Releasing…" : submitted ? "Try release again" : "Release stock"}
      </button>
    </>}>
    <div className={styles.review + " " + styles.reviewSplit}>
      <section className={styles.panel} aria-label="Review outgoing stock">
        <StationReviewHeading heading={heading} title={`Sending stock to ${destinationName}`}
          context={<strong>{branchName} → {destinationName}</strong>} />
        <div className={styles.list} tabIndex={0}><StationReviewLines lines={lines} /></div>
      </section>
      <section className={styles.panel} aria-labelledby="dispatch-confirm">
        <h2 id="dispatch-confirm" className="text-lg font-semibold">Delivery or pickup</h2>
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
        <form id="dispatch-final-check" noValidate onSubmit={release} className={styles.list}>
          <fieldset disabled={pending || submitted !== null} className="space-y-4">
            {device ? <label className="block space-y-1 font-medium">
              <span>Checked and released by</span>
              <select className={stationControl} value={releasingBy} onChange={(event) => {
                setReleasingBy(event.target.value); setPin(""); setError("");
              }}>
                <option value="">Choose who checked and will release</option>
                {device.dispatchers.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
              </select>
            </label> : <label className="block space-y-1 font-medium">
              <span>Checked by</span>
              <select className={stationControl} value={handoff.checkedBy} onChange={(event) => {
                setHandoff({ ...handoff, checkedBy: event.target.value }); setError("");
              }}>
                <option value="">Choose who checked</option>
                <option value="prepared">Same as prepared by</option>
                <PeopleOptions people={data.people} />
              </select>
            </label>}
            <fieldset className="space-y-2">
              <legend className="font-medium">How will the stock get there?</legend>
              <div className="grid grid-cols-2 gap-2">
                {([{ value: "delivery", label: "Delivery" }, { value: "pickup", label: "Pickup" }] as const).map((mode) =>
                  <label key={mode.value} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-border px-3">
                    <input type="radio" name="dispatch-handoff" checked={handoff.mode === mode.value}
                      onChange={() => { setHandoff({ ...handoff, mode: mode.value, name: "" }); setError(""); }} />
                    {mode.label}
                  </label>)}
              </div>
            </fieldset>
            {handoff.mode && <label className="block space-y-1 font-medium">
              <span>{handoff.mode === "delivery" ? "Who is delivering?" : "Who is picking up?"}</span>
              <input className={stationControl} value={handoff.name} maxLength={120} onChange={(event) => {
                setHandoff({ ...handoff, name: event.target.value }); setError("");
              }} />
            </label>}
          </fieldset>
          {device && releasingBy && <fieldset disabled={pending} className="mt-4 space-y-2">
            <label className="block space-y-1 font-medium">
            <span>Personal PIN for {personName(releasingBy)}</span>
            <input className={stationControl} type="password" inputMode="numeric" autoComplete="off"
              aria-label="Personal PIN" placeholder="6-digit PIN" maxLength={6} value={pin} disabled={pending}
              onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 6))} />
            </label>
            <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="PIN keypad">
              {["1","2","3","4","5","6","7","8","9","0"].map((digit) => <button key={digit} type="button"
                className={stationSecondary} disabled={pin.length === 6}
                onClick={() => setPin((value) => (value + digit).slice(0, 6))}>{digit}</button>)}
              <button type="button" className={`${stationSecondary} col-span-2`} disabled={!pin}
                onClick={() => setPin((value) => value.slice(0, -1))}>Delete last digit</button>
            </div>
          </fieldset>}
        </form>
      </section>
    </div>
  </StationFrame>;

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
    {!configured && !setup && <button type="button" className={stationPrimary} onClick={() => setSetup(true)}>Prepare a dispatch</button>}
    {setup && <StationDialog title={adding ? "Add destination" : "Prepare a dispatch"} dispatchSetup={!adding}
      onDismiss={!adding && (startInHistory || previousSetup) ? () => {
        if (previousSetup) {
          setBranch(previousSetup.branch); setDestination(previousSetup.destination); setPreparedBy(previousSetup.preparedBy);
        }
        setPreviousSetup(null); setError(""); setSetup(false);
      } : undefined}>
      {adding ? <form onSubmit={saveDestination} className="space-y-4">
        <label className="block space-y-1 font-medium">
          <span>Destination name</span>
          <input className={stationControl} maxLength={120} value={name} required disabled={pending}
            onChange={(event) => setName(event.target.value)} />
        </label>
        <p className="text-sm">Receiving mode · Record only</p>
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={stationSecondary} disabled={pending}
            onClick={() => { setAdding(false); setError(""); }}>Back to dispatch</button>
          <button className={stationPrimary} disabled={pending}>{pending ? "Saving…" : "Save destination"}</button>
        </div>
      </form> : <form onSubmit={continueToItems} noValidate className="space-y-5">
        <div className="hq-soft-panel grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 rounded-xl border p-4">
          <div className="min-w-0">
            <p className="font-medium">From</p>
            <p className="wrap-anywhere text-xl font-semibold">{branchName || "Choose a source branch"}</p>
          </div>
          <span className="text-xl" aria-hidden="true">→</span>
          <div className="min-w-0">
            <p className="font-medium">To</p>
            <p className="wrap-anywhere text-xl font-semibold">{destinationName || "Choose a destination"}</p>
          </div>
        </div>
        <div className="grid items-start gap-x-7 gap-y-5 sm:grid-cols-2">
          <div className="min-w-0 space-y-4">
            {!device &&
              <fieldset className="space-y-2">
                <legend className="text-lg font-semibold">Send from</legend>
                <div className="grid grid-cols-2 gap-2">
                  {data.branches.map((item) => {
                    const stocked = data.balances.some((balance) => balance.branch_id === item.id && balance.quantity > 0 &&
                      data.products.some((product) => product.id === balance.house_item_id));
                    return <button key={item.id} type="button" aria-pressed={branch === item.id}
                      className={dispatchChoice}
                      onClick={() => { setBranch(item.id); setError(""); }}>
                      {item.name}{!stocked && <span className="block text-sm font-normal">No stock available</span>}
                    </button>;
                  })}
                </div>
              </fieldset>}
            {device ? <fieldset className="space-y-2">
              <legend className="text-lg font-semibold">Who prepared the stock?</legend>
              <div className="grid max-h-[35dvh] grid-cols-2 gap-2 overflow-y-auto">
                {data.people.map((person) => <button key={person.id} type="button" aria-pressed={preparedBy === person.id}
                  className={dispatchChoice}
                  onClick={() => { setPreparedBy(person.id); setError(""); }}>
                  {person.name}{preparedBy === person.id && <span className="absolute right-2 top-2" aria-hidden="true">✓</span>}
                </button>)}
              </div>
            </fieldset> : branch && hasStock && <label className="block space-y-1 font-medium">
              <span>Prepared by</span>
              <select className={stationControl} value={preparedBy} onChange={(event) => setPreparedBy(event.target.value)}>
                <PeopleOptions people={data.people} />
              </select>
            </label>}
            {noStock && <div className="space-y-2 text-sm">{receiveStock}</div>}
          </div>
          <fieldset className="min-w-0 space-y-2" disabled={!branch || !hasStock}>
            <legend className="text-lg font-semibold">Send to</legend>
            <div className="grid max-h-[35dvh] grid-cols-2 gap-2 overflow-y-auto">
              {destinations.map((item) => <button key={item.id} type="button" aria-pressed={destination === item.id}
                className={dispatchChoice}
                onClick={() => { setDestination(item.id); setError(""); }}>
                {item.name}{destination === item.id && <span className="absolute right-2 top-2" aria-hidden="true">✓</span>}
              </button>)}
              {!device && <button type="button" className={stationSecondary + " min-h-16 border-dashed"}
                onClick={() => { setAdding(true); setError(""); }}>+ Add destination</button>}
            </div>
            {device && !destinations.length && <p className="text-sm">Ask the owner to add a destination.</p>}
          </fieldset>
        </div>
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
        <div className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t border-border bg-card pt-3">
          {!configured && (device ? <button type="button" className={stationSecondary + " min-h-12"} onClick={goHome}>Back to Inventory Control Center</button> :
            <Link href={home} className={stationSecondary + " inline-flex min-h-12 items-center !text-inherit"}>Back to Inventory Control Center</Link>)}
          <button className={stationPrimary + " min-h-12 px-6"} disabled={!branch || !hasStock || !destination || !personName(preparedBy)}>Choose items</button>
        </div>
      </form>}
    </StationDialog>}
    {configured && <StationFrame className={styles.widePicker} home={home} onHome={goHome} title="Send stock" route={route} summary={summary}
      change={<button type="button" aria-label="Change dispatch details" className={stationSecondary} onClick={() => {
        setPreviousSetup({ branch, destination, preparedBy });
        setSetup(true); setError(""); setErrorProduct("");
      }}>Change</button>}
      actions={<>
        {options && <span className="self-center text-sm">Add or cancel the current item first.</span>}
        {!lines.length && !options && <span className="self-center text-sm">Choose an item and enter its quantity.</span>}
        <button type="button" className={stationPrimary + " w-full sm:w-auto"} disabled={!lines.length || !!options}
          onClick={() => { setError(""); setErrorProduct(""); setRequestId(crypto.randomUUID()); }}>Review</button>
      </>}>
      <div className={styles.panels}>
        <section className={styles.panel + " " + styles.picker} aria-labelledby="send-picker">
          {hasStock ? <ProductPicker products={data.products} lines={lines} stock={onHand} query={query} setQuery={setQuery} onSelect={setOptions}
            compact={{ workspace: slug, headingId: "send-picker" }} /> : <>
            <h2 id="send-picker" className="text-lg font-semibold">Pick products</h2>
            <p>No stock to send from {branchName}.</p>
            {receiveStock}
          </>}
        </section>
        <section className={styles.panel + " " + styles.selected} aria-labelledby="selected-stock">
          <SelectedStock lines={lines} error={error} errorProduct={errorProduct}
            onEdit={(product) => setOptions([product])}
            onRemove={(id) => { setLines((current) => current.filter((line) => line.product.id !== id)); setError(""); setErrorProduct(""); }} />
        </section>
      </div>
    </StationFrame>}
    {configured && options && <StationQuantity options={options} initial={lines} stock={onHand}
      onAdd={addLine} onDismiss={() => setOptions(null)} />}
  </>;
}
