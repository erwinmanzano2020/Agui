"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { ScheduledProcessing } from "@/lib/operations-processing.types";
import type { ProcessingData, WorkAction, WorkBatch, WorkRequest } from "@/lib/operations-processing.types";
import type { PickerProduct } from "../../types";
import { StationDialog, stationControl, stationPrimary, stationSecondary } from "../../station-dialog";
import { productUnits, showQuantities, type StockLine } from "../../station-quantity";
import { planOutput, type OutputMode } from "./output-plan";
import { BatchPicker, BatchRows } from "./batch-entries";
import { TemplateForm, TemplateVariants } from "./template-form";
import { saveWork } from "./actions";
import { StationReceipt, StationReviewLines } from "../../station-summary";
import { confirmDeviceWork } from "@/app/hq-device/[slug]/actions";
import { OperatorFields, type StationOperator } from "@/app/hq-device/[slug]/operator-fields";

const panel = "min-w-0 space-y-3 rounded-2xl border border-border bg-card p-4";
const card = "min-h-24 rounded-2xl border border-border bg-card p-4 text-left hover:border-current focus-visible:outline-2";
const processingPrimary = `${stationPrimary} min-h-14 px-5`;
const stamp = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });
const labels: Record<WorkAction, string> = {
  progress: "Save progress", ready: "Mark output ready", complete: "Finish batch", return: "Return stock", cancel: "Cancel batch",
};
const activity: Record<WorkAction, string> = {
  progress: "Progress saved", ready: "Output ready", complete: "Batch finished", return: "Material returned", cancel: "Batch cancelled",
};
const lineLabels = { hold: "Set aside", return: "Returned", ready: "Made" };
type View = "new" | "ongoing" | "history" | "templates";
type Side = "materials" | "outputs" | "returns";
type Draft = { schedule?: ScheduledProcessing; id: string; template: string | null; branch: string; name: string; revision: number };

function WorkHistory({ batch }: { batch: WorkBatch }) {
  return <ol className="divide-y divide-border">
    {batch.events.map((event) => <li key={event.sequence} className="space-y-1 py-3">
      <p className="font-medium">{activity[event.action]}{event.stage && ` · ${event.stage}`}</p>
      <p className="text-sm">{stamp.format(new Date(event.recorded_at))} · Recorded by {event.actor}</p>
      <p className="text-sm">Processed by {event.processors.join(", ")}</p>
      {event.note && <p className="text-sm">{event.note}</p>}
      <ul className="text-sm">{event.lines.map((line) =>
        <li key={`${line.kind}/${line.product}`}>{lineLabels[line.kind]} · {line.name} · {line.display}</li>)}</ul>
    </li>)}
  </ol>;
}

function toDraft(batch: WorkBatch): Draft {
  return { id: batch.id, template: batch.template, branch: batch.branch_id, name: batch.name, revision: batch.revision };
}

function hasAmount(row: StockLine) {
  return Object.values(row.entries).some((value) => value.trim() !== "");
}

function ReviewCounts({ title, rows, output = false }: {
  title: string; rows: { id: string; name: string; amount: string }[]; output?: boolean;
}) {
  return <section className={`rounded-xl border p-4 ${output ? "border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/30" : "border-border bg-muted/30"}`}>
    <h3 className="font-semibold">{title}</h3>
    {rows.length ? <ul className="mt-2 divide-y divide-border">
      {rows.map((row) => <li className="py-2" key={row.id}>
        <p className="text-2xl font-bold tabular-nums">{row.amount}</p>
        <p className="break-words text-sm">{row.name}</p>
      </li>)}
    </ul> : <p className="mt-2 text-sm text-muted-foreground">No quantities entered.</p>}
  </section>;
}

function reviewCounts(rows: StockLine[]) {
  return rows.filter(hasAmount).map((row) => ({
    id: row.product.id, name: row.product.name, amount: showQuantities(row),
  }));
}

export function ProcessingStation({ slug, data, initialView, initialBatch, device }: {
  slug: string; data: ProcessingData; initialView: View; initialBatch?: string;
  device?: { home: string; people: StationOperator[]; onHome: () => void };
}) {
  const router = useRouter();
  const [view, setView] = useState<View>(initialView);
  const [draft, setDraft] = useState<Draft | null>(() => {
    const batch = data.work.find((item) => item.id === initialBatch && item.status === "open");
    return batch ? toDraft(batch) : null;
  });
  const [materials, setMaterials] = useState<StockLine[]>([]);
  const [outputs, setOutputs] = useState<StockLine[]>(() => {
    const saved = data.work.find((item) => item.id === draft?.id);
    const template = data.templates.find((item) => item.id === draft?.template);
    const options = saved?.allowedOutputs ?? template?.outputs ?? (template ? [template.output] : []);
    const output = options.length === 1 ? options[0] : undefined;
    const product = output && data.products.find((item) => item.id === output);
    return product ? [{ product, entries: {} }] : [];
  });
  const [returns, setReturns] = useState<StockLine[]>([]);
  const [returning, setReturning] = useState(false);
  const [picker, setPicker] = useState<Side | null>(null);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [people, setPeople] = useState<string[]>([]);
  const [temporary, setTemporary] = useState<string[]>([]);
  const [newName, setNewName] = useState("");
  const [stage, setStage] = useState("");
  const [note, setNote] = useState("");
  const [review, setReview] = useState<WorkRequest | null>(null);
  const [decision, setDecision] = useState<"check" | "continue" | null>(null);
  const [leave, setLeave] = useState(false);
  const [notice, setNotice] = useState("");
  const [receipt, setReceipt] = useState<{ id: string; name: string; branch: string; finished: StockLine[] } | null>(null);
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const [employee, setEmployee] = useState("");
  const [pin, setPin] = useState("");
  const [pending, startTransition] = useTransition();
  const peopleButton = useRef<HTMLButtonElement>(null);
  const attempt = useRef<{ fingerprint: string; id: string } | null>(null);
  const products = new Map(data.products.map((item) => [item.id, item]));
  const branchNames = new Map(data.branches.map((item) => [item.id, item.name]));
  const template = data.templates.find((item) => item.id === draft?.template);
  const batch = data.work.find((item) => item.id === draft?.id);
  const allowedOutputs = (batch?.template ? batch.allowedOutputs : undefined)
    ?? template?.outputs ?? (template ? [template.output] : undefined);
  const allowedMaterials = (batch?.template ? batch.allowedMaterials : undefined) ?? template?.materials;
  const ongoing = data.work.filter((item) => item.status === "open");
  const [outputMode, setOutputMode] = useState<OutputMode>(null);
  const plan = planOutput(batch?.events ?? [], outputs, outputMode);
  const hasReady = Boolean(batch?.events.some((event) => event.lines.some((line) => line.kind === "ready")));
  const held = new Map(batch?.held.map((line) => [line.product, { quantity: line.quantity, unit: line.unit }]) ?? []);
  const available = new Map(data.balances.filter((line) => line.branch_id === draft?.branch)
    .map((line) => [line.product, { quantity: line.quantity, unit: line.unit }]));
  const roster = data.people.filter((person) => people.includes(person.id));
  const processors = [...roster.map((person) => person.name), ...temporary];
  const hasNewMaterials = materials.some(hasAmount);
  const hasNewOutput = outputs.some(hasAmount);
  const defaultBranch = data.branches.length === 1 ? data.branches[0].id : "";
  const setters = { materials: setMaterials, outputs: setOutputs, returns: setReturns };
  const allRows = { materials, outputs, returns };
  const ids = { materials: "materials-used", outputs: "finished-output", returns: "return-materials" };

  function clearDraft() {
    setMaterials([]);
    setOutputs([]);
    setOutputMode(null);
    setReturns([]);
    setReturning(false);
    setPeople([]);
    setTemporary([]);
    setStage("");
    setNote("");
    setReview(null);
    setDecision(null);
    setError("");
    setStale(false);
    attempt.current = null;
  }

  function start(id: string | null, schedule?: ScheduledProcessing) {
    const chosen = data.templates.find((item) => item.id === id);
    const finished = schedule ? products.get(schedule.product)
      : chosen && (chosen.outputs?.length ?? 1) === 1 ? products.get(chosen.output) : undefined;
    const onlyMaterial = chosen?.materials.length === 1 ? products.get(chosen.materials[0]) : undefined;
    clearDraft();
    setNotice("");
    setDraft({ id: schedule?.id ?? crypto.randomUUID(), schedule, template: id, branch: schedule?.branch ?? defaultBranch, name: chosen?.name ?? "Custom processing", revision: 0 });
    setMaterials(onlyMaterial ? [{ product: onlyMaterial, entries: {} }] : []);
    setOutputs(finished ? [{ product: finished, entries: {} }] : []);
  }

  function reopen(current: WorkBatch) {
    clearDraft();
    setNotice("");
    setDraft(toDraft(current));
    setStage(current.events.at(-1)?.stage ?? "");
    const savedTemplate = data.templates.find((item) => item.id === current.template);
    const choices = current.allowedOutputs ?? savedTemplate?.outputs ?? (savedTemplate ? [savedTemplate.output] : []);
    const finished = choices.length === 1 ? products.get(choices[0]) : undefined;
    if (finished) setOutputs([{ product: finished, entries: {} }]);
  }

  function leaveDraft(savedProgress = false) {
    clearDraft();
    setDraft(null);
    setLeave(false);
    setView(savedProgress || draft?.revision ? "ongoing" : "new");
  }

  function requestExit() {
    const typed = [...materials, ...outputs, ...returns].some(hasAmount) || Boolean(note.trim());
    if (typed) setLeave(true);
    else leaveDraft();
  }

  function change(side: Side, line: StockLine) {
    setters[side]((current) => current.map((row) => row.product.id === line.product.id ? line : row));
    setError("");
  }

  function checkBatch() {
    if (!draft || pending || stale) return;
    if (!draft.branch) {
      setError("Choose a branch.");
      document.getElementById("processing-branch")?.focus();
      return;
    }
    if (!processors.length) {
      setError("Choose who worked on this batch.");
      setPeopleOpen(true);
      return;
    }
    if (draft.revision && batch?.revision !== draft.revision) {
      setError("This batch changed. Reload before continuing.");
      setStale(true);
      router.refresh();
      return;
    }
    if (plan.error) { setError(plan.error); return; }
    setError("");
    setDecision("check");
  }

  function reviewAction(action: WorkAction) {
    if (!draft || pending || stale) return;
    setDecision(null);
    setError("");
    const inputSide = action === "return" ? "returns" : "materials";
    const inputRows = ["progress", "complete", "return"].includes(action) ? allRows[inputSide].filter(hasAmount) : [];
    const outputRows = ["ready", "complete"].includes(action) ? plan.additions : [];
    const focusAmount = (side: Side, row?: StockLine) => {
      const item = row ?? allRows[side][0];
      requestAnimationFrame(() => document.getElementById(item ? `${ids[side]}-${item.product.id}` : ids[side])?.focus());
    };
    if (!draft.branch) {
      setError("Choose a branch.");
      document.getElementById("processing-branch")?.focus();
      return;
    }
    if (action === "ready" && materials.some(hasAmount)) {
      setError("Save the new materials before marking output ready.");
      return;
    }
    if (action === "progress" && !inputRows.length && !stage.trim() && !note.trim()) {
      setError("Enter a material quantity, stage, or note to save your progress.");
      focusAmount("materials");
      return;
    }
    if ((action === "complete" || action === "ready") && !inputRows.length && !held.size && !hasReady) {
      setError("Enter how much material you used.");
      focusAmount("materials");
      return;
    }
    if ((action === "ready" || action === "complete" && !hasReady && !(draft.revision && note.trim())) && !outputRows.length) {
      setError("Enter how much you made.");
      focusAmount("outputs");
      return;
    }
    if (action === "return" && !inputRows.length) {
      setError("Enter how much stock to return.");
      focusAmount("returns");
      return;
    }
    for (const [side, rows] of [[inputSide, inputRows], ["outputs", outputRows]] as const) {
      const invalid = rows.find((row) => {
        let positive = false;
        for (const unit of productUnits(row.product)) {
          const value = row.entries[unit.code]?.trim();
          if (!value) continue;
          if (!/^\d{1,7}(?:\.\d{1,3})?$/.test(value) || (unit.whole && !Number.isInteger(Number(value)))) return true;
          positive ||= Number(value) > 0;
        }
        return !positive;
      });
      if (invalid) {
        setError(`Check the quantity for ${invalid.product.name}.`);
        focusAmount(side, invalid);
        return;
      }
    }
    if (!roster.length && !temporary.length) {
      setError("Choose who worked on this batch.");
      peopleButton.current?.focus();
      return;
    }
    const fields = (rows: StockLine[]) => rows.map(({ product, entries }) => ({
      product: product.id,
      entries: Object.fromEntries(Object.entries(entries).filter(([, value]) => Number(value) > 0).map(([unit, value]) => [unit, value.trim()])),
    }));
    const request = {
      p_work: draft.id, p_branch: draft.branch, p_template: draft.template, p_name: draft.name,
      p_revision: draft.revision, p_action: action, p_inputs: fields(inputRows), p_outputs: fields(outputRows),
      p_people: [...roster.map(({ id }) => ({ id })), ...temporary.map((name) => ({ name }))], p_stage: stage, p_note: note,
    };
    const fingerprint = JSON.stringify(request);
    if (attempt.current?.fingerprint !== fingerprint) attempt.current = { fingerprint, id: crypto.randomUUID() };
    setReview({ ...request, p_request: attempt.current.id });
  }

  function confirm() {
    if (!review || !draft || pending) return;
    setError("");
    startTransition(async () => {
      try {
        const result = device ? await confirmDeviceWork(slug, employee, pin, review) : await saveWork(slug, review);
        if (result.error) {
          setError(result.error);
          if (result.stale) {
            setStale(true);
            setReview(null);
            router.refresh();
          }
          return;
        }
        if (result.revision === undefined) return;
        setNotice(`${activity[review.p_action]} · ${draft.id.slice(0, 8).toUpperCase()}`);
        if (review.p_action === "complete" || review.p_action === "cancel") {
          if (review.p_action === "complete") {
            setReceipt({ id: draft.id, name: draft.name, branch: branchNames.get(draft.branch) ?? "", finished: plan.additions });
          }
          clearDraft();
          setDraft(null);
          setView("history");
          return;
        }
        setDraft({ ...draft, revision: result.revision });
        setReview(null);
        setNote("");
        attempt.current = null;
        if (review.p_action === "progress") {
          setMaterials([]);
          if (hasNewOutput) setDecision("continue");
          else leaveDraft(true);
        }
        if (review.p_action === "ready") {
          setOutputMode(null);
          const finished = allowedOutputs?.length === 1 ? products.get(allowedOutputs[0]) : undefined;
          setOutputs(finished ? [{ product: finished, entries: {} }] : []);
        }
        if (review.p_action === "return") {
          setReturning(false);
          setReturns([]);
        }
      } catch {
        setError("Could not confirm the save. Try again with the same batch.");
      } finally {
        setPin("");
      }
    });
  }

  function chooseProduct(product: PickerProduct) {
    if (!picker) return;
    setters[picker]((current) => current.some((row) => row.product.id === product.id)
      ? current : [...current, { product, entries: {} }]);
  }

  function startReturn() {
    setReturns(Array.from(held.keys()).flatMap((id) => {
      const product = products.get(id);
      return product ? [{ product, entries: {} }] : [];
    }));
    setReturning(true);
  }

  const candidates = picker === "outputs" ? data.products.filter((item) => !materials.some((row) => row.product.id === item.id)
    && (!allowedOutputs || allowedOutputs.includes(item.id)))
    : data.products.filter((item) => !outputs.some((row) => row.product.id === item.id)
      && (!allowedMaterials || allowedMaterials.includes(item.id)));
  const readyTotal = new Map<string, { name: string; unit: string; quantity: number }>();
  for (const event of batch?.events ?? []) for (const line of event.lines) {
    if (line.kind !== "ready") continue;
    const key = `${line.product}/${line.unit}`;
    readyTotal.set(key, { name: line.name, unit: line.unit, quantity: line.quantity + (readyTotal.get(key)?.quantity ?? 0) });
  }

  if (receipt) return <StationReceipt title="Batch finished" reference={receipt.id}
    home={device?.home ?? `/company/${slug}/operations/hq-station`} onHome={device?.onHome}
    next={<button className={stationSecondary} onClick={() => setReceipt(null)}>View history</button>}>
    <p className="font-semibold">{receipt.name} · {receipt.branch}</p>
    {receipt.finished.length > 0 && <div>
      <p className="text-sm text-muted-foreground">Added to stock in the last update</p>
      <StationReviewLines lines={receipt.finished} />
    </div>}
  </StationReceipt>;

  return <main className={`hq-processing-workspace mx-auto max-w-6xl space-y-4 px-3 py-4 sm:px-5 sm:py-6 ${draft ? "hq-processing-draft" : ""}`}>
    {notice && <p role="status" className={panel}>{notice}</p>}
    {!draft ? <>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-2.5">
        <div className="flex flex-wrap items-center gap-3">
          {device && <button type="button" className={stationSecondary} onClick={device.onHome}>Back to Inventory Control Center</button>}
          <h1 className="text-2xl font-semibold">Processing</h1>
        </div>
        <nav aria-label="Processing views" className="flex flex-wrap gap-2">
          {([
            ["new", "New batch"], ["ongoing", `Continue a batch (${ongoing.length})`], ["history", "History"],
            ...(data.can_manage ? [["templates", "Manage templates"]] : []),
          ] as [View, string][]).map(([target, label]) => <button type="button" key={target}
            className={`${stationSecondary} aria-pressed:bg-muted aria-pressed:font-semibold`}
            aria-pressed={view === target} onClick={() => setView(target)}>{label}</button>)}
        </nav>
      </header>
      {view === "new" && <section className="space-y-3">
        {!!data.scheduled?.length && <div className="space-y-2">
          <h2 className="text-xl font-semibold">Scheduled batches</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {data.scheduled.map((schedule) => <button type="button" className={card} key={schedule.id}
              onClick={() => start(schedule.template, schedule)}>
              <strong>{products.get(schedule.product)?.name}</strong>
              <span className="block">{branchNames.get(schedule.branch)} · {schedule.quantity} {schedule.unit}</span>
              <span className="block text-sm">Start {schedule.start} · Ready {schedule.ready}</span>
            </button>)}
          </div>
        </div>}
        <h2 className="text-xl font-semibold">Start a new batch</h2>
        {!data.branches.length ? <p>Ask a manager to assign a branch before starting a batch.</p> :
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {data.templates.map((item) => {
              const product = products.get(item.output);
              const materialNames = item.materials.flatMap((id) => {
                const material = products.get(id);
                return material ? [material.name] : [];
              });
              const ready = Boolean(product && materialNames.length);
              const outputCount = item.outputs?.length ?? 1;
              return <button type="button" className={`${card} disabled:opacity-50`} disabled={!ready}
                key={item.id} onClick={() => start(item.id)}>
                <span className="block text-lg font-semibold">{item.name}</span>
                <span className="block text-sm text-muted-foreground">{ready
                  ? `${materialNames.slice(0, 2).join(" + ")}${materialNames.length > 2 ? " + more" : ""} → ${outputCount > 1 ? `${outputCount} output choices` : product?.name}`
                  : "Template items unavailable"}</span>
              </button>;
            })}
            <button type="button" className={`${card} border-dashed`} onClick={() => start(null)}>
              <span className="block text-lg font-semibold">Custom processing</span>
              <span className="block text-sm text-muted-foreground">Choose your own materials and outputs.</span>
            </button>
          </div>}
      </section>}
      {view === "ongoing" && <section className="space-y-3">
        <h2 className="text-xl font-semibold">Continue a batch</h2>
        {ongoing.length ? <div className="grid gap-3 sm:grid-cols-2">
          {ongoing.map((item) => <button className={card} type="button" key={item.id} onClick={() => reopen(item)}>
            <span className="block text-lg font-semibold">{item.name}</span>
            <span className="block text-sm">{branchNames.get(item.branch_id)} · {item.id.slice(0, 8).toUpperCase()}</span>
            <span className="block text-sm text-muted-foreground">
              {item.events.at(-1)?.stage || activity[item.events.at(-1)?.action ?? "progress"]} · {stamp.format(new Date(item.changed_at))}
            </span>
          </button>)}
        </div> : <p>No batches in progress.</p>}
      </section>}
      {view === "templates" && data.can_manage && <section className="space-y-2">
        <TemplateForm slug={slug} products={data.products} />
        {data.templates.map((item) => <TemplateVariants key={item.id} slug={slug} template={item} products={data.products} />)}
      </section>}
      {view === "history" && <section className={panel}>
        <h2 className="text-xl font-semibold">Processing history</h2>
        {data.can_manage && !device && <a className="font-medium underline" href={"/company/"+slug+"/operations/inventory/trace?view=history"}>History &amp; Correction</a>}
        {data.work.every((item) => item.status === "open") && !data.history.length && <p>No closed batches yet.</p>}
        {data.work.filter((item) => item.status !== "open").map((item) => <details key={item.id} className="rounded-xl border border-border px-3 py-2">
          <summary className="cursor-pointer font-medium">{item.name} · {item.id.slice(0, 8).toUpperCase()} · {item.status}</summary>
          <p className="text-sm">{branchNames.get(item.branch_id)}</p>
          <WorkHistory batch={item} />
        </details>)}
        {data.history.map((item) => <details key={item.id} className="rounded-xl border border-border px-3 py-2">
          <summary className="cursor-pointer font-medium">{item.name} · {item.id.slice(0, 8).toUpperCase()}</summary>
          <p>{item.branch} · {stamp.format(new Date(item.posted_at))} · {item.processors.join(", ")}</p>
          <ul>{item.lines.map((line) => <li key={`${line.product_name}/${line.quantity}`}>
            {line.quantity < 0 ? "Used" : "Made"} · {line.product_name} · {line.entered_display}
          </li>)}</ul>
        </details>)}
      </section>}
    </> : <>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-2.5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{draft.name || "Custom processing"}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{branchNames.get(draft.branch)}
            {draft.revision > 0 && ` · Ongoing · ${draft.id.slice(0, 8).toUpperCase()}`}</p>
        </div>
        <button type="button" className={stationSecondary} disabled={pending} onClick={requestExit}>Change process</button>
      </header>
      {!draft.revision && !draft.schedule && (!draft.template || data.branches.length > 1) && <div className="flex flex-wrap items-end gap-3">
        {!draft.template && !draft.revision && <label className="text-sm font-medium">Batch name
          <input className={stationControl} maxLength={100} value={draft.name}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
        </label>}
        {!draft.revision && data.branches.length > 1 && <label className="text-sm font-medium">Process at
          <select id="processing-branch" className={stationControl} value={draft.branch}
            onChange={(event) => setDraft({ ...draft, branch: event.target.value })}>
            <option value="">Choose a branch</option>
            {data.branches.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>}
      </div>}
      <details className="rounded-xl border border-border bg-card px-4">
        <summary className="flex min-h-11 cursor-pointer items-center font-medium">More details <span aria-hidden="true" className="ml-auto">▾</span></summary>
        <div className="flex flex-wrap items-end gap-3 pb-4">
          <label className="text-sm font-medium">Stage (optional)
            {template?.stages.length ? <select className={stationControl} value={stage} onChange={(event) => setStage(event.target.value)}>
              <option value="">Choose a stage</option>
              {template.stages.map((item) => <option key={item}>{item}</option>)}
            </select> : <input className={stationControl} maxLength={50} value={stage} placeholder="Hal. Prep"
              onChange={(event) => setStage(event.target.value)} />}
          </label>
          <label className="min-w-40 flex-1 text-sm font-medium">Note (optional)
            <input className={stationControl} maxLength={400} value={note} onChange={(event) => setNote(event.target.value)} />
          </label>
        </div>
      </details>
      {(held.size > 0 || readyTotal.size > 0) && <div className="grid gap-3 sm:grid-cols-2">
        <section aria-label="In processing" className={panel}><h2 className="font-semibold">In processing</h2>
          {batch?.held.map((line) => <p key={line.product}>{products.get(line.product)?.name ?? "Material"} · {line.quantity} {line.unit}</p>)}
        </section>
        <section aria-label="Ready stock" className={panel}><h2 className="font-semibold">Already in stock</h2>
          {readyTotal.size ? Array.from(readyTotal, ([key, line]) =>
            <p key={key}>{line.name} · {Number(line.quantity.toFixed(3))} {line.unit}</p>)
            : <p className="text-sm text-muted-foreground">No output ready yet.</p>}
        </section>
      </div>}
      {draft.revision > 0 && <p className="text-sm text-muted-foreground">
        Enter only newly used materials. Leave output blank to finish with no extra stock.
      </p>}
      <div className="grid gap-3 md:grid-cols-2">
        <BatchRows id={ids.materials} title="Materials used" rows={materials} stock={available}
          onPick={() => setPicker("materials")} addLabel="+ Add material"
          onChange={(line) => change("materials", line)}
          onRemove={(id) => setMaterials((rows) => rows.filter((row) => row.product.id !== id))} />
        <div className="min-w-0 space-y-2">
        {hasReady && <fieldset className="space-y-2 rounded-xl border border-border bg-card p-3">
          <legend className="px-1 font-semibold">What are you entering?</legend>
          <div className="flex flex-wrap gap-2">
            {(["additional", "total"] as const).map((mode) => <button key={mode} type="button"
              className={outputMode === mode ? stationPrimary : stationSecondary} aria-pressed={outputMode === mode}
              onClick={() => { setOutputMode(mode); setError(""); }}>{mode === "additional" ? "Extra output only" : "Total so far"}</button>)}
          </div>
          <p className="text-sm">{outputMode === "total" ? "Include previous output for each entered product. Only the difference goes into stock." : "Use extra output for this run or total for the entire batch."}</p>
        </fieldset>}
        <BatchRows id={ids.outputs} title={outputMode === "total" ? "Total made so far" : "Output made"} rows={outputs}
          addLabel="+ Add output" onPick={() => setPicker("outputs")}
          onChange={(line) => change("outputs", line)}
          onRemove={(id) => setOutputs((rows) => rows.filter((row) => row.product.id !== id))} />
        {hasReady && plan.summary.map((line) => <p key={line} className="text-sm font-medium">{line}</p>)}
        </div>
      </div>
      {returning && <BatchRows id={ids.returns} title="Stock to return" rows={returns} stock={held} addLabel=""
        onChange={(line) => change("returns", line)} />}
      <footer className="hq-processing-footer z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-3 shadow-sm">
        <button ref={peopleButton} type="button" disabled={pending}
          className={`${stationSecondary} min-w-0 max-w-full text-left`} onClick={() => setPeopleOpen(true)}>
          <span className="block text-xs font-semibold text-muted-foreground">Processed by</span>
          <span className="block break-words">{processors.join(", ") || "Choose staff"}</span>
        </button>
        <div className="flex flex-wrap gap-2">
          {returning ? <>
            <button className={stationSecondary} onClick={() => setReturning(false)}>Back to batch</button>
            <button className={stationPrimary} onClick={() => reviewAction("return")}>Review return</button>
          </> : <>
            {!processors.length && <p className="self-center text-sm text-muted-foreground">Choose who worked on this batch.</p>}
            {processors.length > 0 && !hasNewMaterials && !hasNewOutput && !held.size && !hasReady &&
              <p className="self-center text-sm text-muted-foreground">Enter how much material you used.</p>}
            {Boolean(draft.revision) && !hasNewMaterials && !hasNewOutput && !note.trim() &&
              <button type="button" className={stationSecondary} disabled={pending} onClick={() => { leaveDraft(true); setView("new"); }}>Park & start another</button>}
            <button className={`${processingPrimary} min-w-36`} disabled={pending || stale} onClick={checkBatch}>Review</button>
          </>}
        </div>
        {error && !review && <p role="alert" className="w-full text-sm text-red-700 dark:text-red-300">{error}</p>}
        {stale && batch && <button className={stationSecondary} onClick={() => reopen(batch)}>Reload batch</button>}
      </footer>
      {batch && <details className={panel}><summary className="cursor-pointer font-semibold">Batch activity</summary>
        <WorkHistory batch={batch} />
        {held.size > 0 && !hasReady && <button className={stationSecondary} onClick={startReturn}>Return unused stock</button>}
        {!hasReady && <button className={stationSecondary} onClick={() => reviewAction("cancel")}>Cancel batch and return held stock</button>}
      </details>}
    </>}
    {picker && <BatchPicker title={picker === "materials" ? "Choose materials" : "Choose outputs"}
      products={candidates} lines={allRows[picker]} stock={picker === "materials" && draft?.branch ? available : undefined}
      onPick={chooseProduct} close={() => setPicker(null)} />}
    {peopleOpen && <StationDialog title="Who worked on this batch?" onDismiss={() => setPeopleOpen(false)}>
      <div className="flex flex-wrap gap-2">
        {data.people.map((item) => <button key={item.id} type="button" aria-pressed={people.includes(item.id)}
          className={`${stationSecondary} aria-pressed:bg-muted aria-pressed:font-semibold`}
          onClick={() => setPeople((current) => current.includes(item.id) ? current.filter((id) => id !== item.id) : [...current, item.id])}>
          {item.name}
        </button>)}
      </div>
      <form className="my-3 flex flex-wrap items-end gap-2" onSubmit={(event) => {
        event.preventDefault();
        const name = newName.trim();
        if (name && !temporary.includes(name)) setTemporary((current) => [...current, name]);
        setNewName("");
      }}>
        <label className="min-w-0 flex-1">Temporary or unlisted staff
          <input className={stationControl} maxLength={100} value={newName} onChange={(event) => setNewName(event.target.value)} />
        </label>
        <button className={stationSecondary} disabled={!newName.trim()}>Add name</button>
      </form>
      {temporary.map((name) => <button className={stationSecondary} type="button" key={name}
        onClick={() => setTemporary((current) => current.filter((item) => item !== name))}>Remove {name}</button>)}
      <button type="button" className={`mt-3 ${stationPrimary}`} onClick={() => setPeopleOpen(false)}>Done</button>
    </StationDialog>}
    {leave && <StationDialog title="Leave this batch?" onDismiss={() => setLeave(false)}>
      <p className="mb-4">Amounts and notes you haven’t saved on this screen will be cleared.</p>
      <div className="flex gap-2">
        <button className={stationSecondary} onClick={() => setLeave(false)}>Keep editing</button>
        <button className={stationPrimary} onClick={() => leaveDraft()}>Leave batch</button>
      </div>
    </StationDialog>}
    {decision && !review && <StationDialog title={decision === "check" ? "Review quantities" : "Still in progress"} onDismiss={() => setDecision(null)}>
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">{draft?.name} · {branchNames.get(draft?.branch ?? "")}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <ReviewCounts title="New materials used" rows={reviewCounts(materials)} />
          <ReviewCounts title="New output" rows={reviewCounts(plan.additions)} output />
        </div>
        {hasReady && plan.summary.map((line) => <p className="text-sm font-medium" key={line}>{line}</p>)}
        <p className="text-sm"><strong>Processed by</strong> · {processors.join(", ")}</p>
        {device && <OperatorFields people={device.people} employee={employee} setEmployee={setEmployee}
          pin={pin} setPin={setPin} label="Recorded by" pending={pending} />}
        {decision === "check" ? <>
          <h3 className="text-xl font-semibold">Is the whole batch ready to close?</h3>
          <div className="grid gap-2 sm:grid-cols-2">
            <button className={`${stationSecondary} min-h-14 text-base`} onClick={() => setDecision("continue")}>Still in progress</button>
            <button className={processingPrimary} onClick={() => reviewAction("complete")}>Yes, finish batch</button>
          </div>
        </> : <>
          {hasNewOutput && hasNewMaterials && <p className="text-sm">Save your materials first. Then you can add finished output to stock.</p>}
          {hasNewOutput && !hasNewMaterials && !held.size && !hasReady &&
            <p className="text-sm">Record the materials used before adding finished output to stock.</p>}
          {plan.additions.length > 0 && !hasNewMaterials && Boolean(draft?.revision) && (held.size > 0 || hasReady) &&
            <button className={`${processingPrimary} w-full`} onClick={() => reviewAction("ready")}>
              Mark output ready
            </button>}
          {(!draft?.revision || hasNewMaterials || !hasNewOutput || Boolean(note.trim())) &&
            <button className={`${stationSecondary} min-h-14 w-full text-base`} onClick={() => reviewAction("progress")}>
              {hasNewOutput ? "Save materials first" : "Save and come back later"}
            </button>}
        </>}
        <button className={stationSecondary} onClick={() => setDecision(null)}>Edit batch</button>
      </div>
    </StationDialog>}
    {review && <StationDialog title={labels[review.p_action]} onDismiss={pending ? undefined : () => setReview(null)}>
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">{draft?.name} · {branchNames.get(draft?.branch ?? "")}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {!!review.p_inputs.length && <ReviewCounts
            title={review.p_action === "return" ? "Returning to stock" : "Removing from stock"}
            rows={reviewCounts(review.p_action === "return" ? returns : materials)} />}
          {!!review.p_outputs.length && <ReviewCounts title="Adding to stock" rows={reviewCounts(plan.additions)} output />}
          {(review.p_action === "complete" || review.p_action === "cancel") && held.size > 0 && <ReviewCounts
            title={review.p_action === "cancel" ? "Returning to stock" : "Held materials to record as used"}
            rows={batch?.held.map((line) => ({
              id: line.product, name: products.get(line.product)?.name ?? "Material", amount: `${line.quantity} ${line.unit}`,
            })) ?? []} />}
        </div>
        {hasReady && ["ready", "complete"].includes(review.p_action) && (plan.summary.length
          ? plan.summary.map((line) => <p key={line} className="font-medium">{line}</p>)
          : <p>Previously posted output stays in stock. No new output will be added.</p>)}
        {review.p_action === "complete" && <p>This will close the batch.</p>}
        {review.p_action === "ready" && <p>The output will be available to use or send. You can keep working on the batch.</p>}
        {review.p_action === "progress" && <p>{hasNewOutput
          ? "This saves the materials used. Your output quantities will stay on screen for your next review."
          : "You can reopen this from Continue a batch."}</p>}
        {review.p_stage && <p className="text-sm">Stage · {review.p_stage}</p>}
        {review.p_note && <p className="break-words text-sm">{review.p_note}</p>}
        <p className="text-sm"><strong>Processed by</strong> · {processors.join(", ")}</p>
        {error && <p role="alert" className="text-red-700 dark:text-red-300">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button className={stationSecondary} disabled={pending} onClick={() => setReview(null)}>Edit batch</button>
          <button className={processingPrimary} disabled={pending || Boolean(device && (!employee || pin.length !== 6))} onClick={confirm}>
            {pending ? "Saving…" : labels[review.p_action]}
          </button>
        </div>
      </div>
    </StationDialog>}
  </main>;

}
