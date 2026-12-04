"use client";

import { useEffect, useRef, useState } from "react";
import { stationControl, stationSecondary } from "../station-controls";
import type { ReceivingDetailsDraft, ReceivingField, ReceivingProblem } from "../receiving-details";

const documents = { dr: "Delivery Receipt", invoice: "Invoice", receipt: "Receipt", none: "No receipt" };
const sourceNames = { supplier_delivery: "Supplier delivery", own_procurement: "Bought it ourselves" };
const choice = "hq-choice flex min-h-16 items-center rounded-xl border border-border bg-card px-4 text-left text-base font-semibold";

export function ReceivingDetailsFields({ value, problem, suppliers, onChange, onPaperless }: {
  value: ReceivingDetailsDraft;
  problem: ReceivingProblem | null;
  suppliers: string[];
  onChange: (value: ReceivingDetailsDraft) => void;
  onPaperless: (value: ReceivingDetailsDraft) => void;
}) {
  const steps = useRef<HTMLDivElement>(null);
  const [findSupplier, setFindSupplier] = useState(false);
  const official = value.source === "supplier_delivery";
  const stage = !value.source ? "source" : !value.document ? "document" : "details";
  const recent = Array.from(new Set(suppliers)).slice(0, 4);

  useEffect(() => {
    if (stage !== "source") steps.current?.focus({ preventScroll: true });
  }, [stage]);

  const update = <Field extends ReceivingField>(field: Field, input: ReceivingDetailsDraft[Field]) =>
    onChange({ ...value, [field]: input });
  const fieldProps = (field: ReceivingField) => ({
    id: `receiving-${field}`,
    "aria-invalid": problem?.field === field,
    "aria-describedby": problem?.field === field ? `receiving-error-${field}` : undefined,
    className: stationControl + (problem?.field === field ? " !border-red-600" : ""),
  });
  const error = (field: ReceivingField) => problem?.field === field &&
    <p id={`receiving-error-${field}`} role="alert" className="text-sm text-red-700 dark:text-red-300">{problem.message}</p>;

  function chooseDocument(document: "dr" | "invoice" | "receipt" | "none") {
    const next = { ...value, document, reference_number: "" };
    if (document === "none") onPaperless(next);
    else onChange(next);
  }

  return <div ref={steps} tabIndex={-1} className="space-y-4 focus:outline-none">
    {value.source && <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="font-semibold">{sourceNames[value.source]}</span>
      <button type="button" className={stationSecondary} onClick={() => {
        setFindSupplier(false);
        onChange({ ...value, source: "", supplier: "", document: "", reference_number: "" });
      }}>Change source</button>
      {value.document && <>
        <span className="font-semibold">{documents[value.document]}</span>
        <button type="button" className={stationSecondary}
          onClick={() => onChange({ ...value, document: "", reference_number: "" })}>Change document</button>
      </>}
    </div>}
    {stage === "source" && <fieldset id="receiving-source" className="space-y-2" tabIndex={-1}>
      <legend className="mb-2 text-lg font-semibold">Where did the stock come from?</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        <button type="button" data-dialog-initial-focus className={choice}
          onClick={() => update("source", "supplier_delivery")}>Supplier delivery</button>
        <button type="button" className={choice} onClick={() => update("source", "own_procurement")}>Bought it ourselves</button>
      </div>
      {error("source")}
    </fieldset>}
    {stage === "document" && <fieldset id="receiving-document" className="space-y-2" tabIndex={-1}>
      <legend className="mb-2 text-lg font-semibold">{official ? "Which document came with the delivery?" : "Do you have a receipt?"}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {official ? <>
          <button type="button" className={choice} onClick={() => chooseDocument("dr")}>Delivery Receipt (DR)</button>
          <button type="button" className={choice} onClick={() => chooseDocument("invoice")}>Invoice</button>
          <button type="button" className={choice} onClick={() => chooseDocument("receipt")}>Receipt</button>
        </> : <>
          <button type="button" className={choice} onClick={() => chooseDocument("receipt")}>I have a receipt</button>
          <button type="button" className={choice} onClick={() => chooseDocument("none")}>No receipt</button>
        </>}
      </div>
      {official && <details className="text-sm">
        <summary className="flex min-h-11 cursor-pointer items-center underline">No delivery document?</summary>
        <p>Ask your supervisor to check the delivery before you continue.</p>
      </details>}
      {error("document")}
    </fieldset>}
    {stage === "details" && <>
      {official && <section className="space-y-2" aria-label="Supplier">
        <h3 className="text-lg font-semibold">Who is the supplier?</h3>
        {recent.length > 0 && <div className="grid gap-2 sm:grid-cols-2">
          {recent.map((name) => <button key={name} type="button" className={choice} aria-pressed={value.supplier === name}
            onClick={() => { setFindSupplier(false); update("supplier", name); }}>{name}</button>)}
        </div>}
        {(findSupplier || !recent.length || !!problem && problem.field === "supplier" || value.supplier && !recent.includes(value.supplier)) ?
          <label className="block space-y-1">
            <span>Supplier name</span>
            <input {...fieldProps("supplier")} value={value.supplier} maxLength={120} autoComplete="off" list="hq-receive-suppliers"
              onChange={(event) => update("supplier", event.target.value)} />
            <datalist id="hq-receive-suppliers">{suppliers.map((item) => <option key={item} value={item} />)}</datalist>
          </label> :
          <button type="button" id="receiving-supplier" className={stationSecondary}
            onClick={() => { setFindSupplier(true); requestAnimationFrame(() => document.getElementById("receiving-supplier")?.focus()); }}>
            Enter another supplier
          </button>}
        {error("supplier")}
      </section>}
      {value.document !== "none" && <label className="block space-y-1 font-medium">
        <span>{value.document === "dr" ? "DR number" : value.document === "invoice" ? "Invoice number" : "Receipt number"}
          {!official && " (optional)"}</span>
        <input {...fieldProps("reference_number")} value={value.reference_number} maxLength={80}
          onChange={(event) => update("reference_number", event.target.value)} />
        {error("reference_number")}
      </label>}
      <details className="rounded-lg border border-border px-3" open={problem?.field === "notes"}>
        <summary className="flex min-h-11 cursor-pointer items-center font-medium">More details</summary>
        {!official && <label className="mb-3 block">Store name (optional)
          <input {...fieldProps("supplier")} value={value.supplier} maxLength={120}
            onChange={(event) => update("supplier", event.target.value)} />
          {error("supplier")}
        </label>}
        <label className="mb-3 block">Notes (optional)
          <textarea {...fieldProps("notes")} value={value.notes} maxLength={500} rows={2}
            onChange={(event) => update("notes", event.target.value)} />
          {error("notes")}
        </label>
      </details>
    </>}
  </div>;
}
