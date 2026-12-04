"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ProductPicker } from "../product-picker";
import { StationDialog, stationControl, stationPrimary, stationSecondary } from "../station-dialog";
import { SelectedStock, StationQuantity, type StockLine } from "../station-quantity";
import type { CatalogProduct, DeliveryLine, PickerData, PickerProduct, ReceivingDetails } from "../types";
import { describeReceivingDetails, emptyReceivingDetails, prepareReceivingDetails, type ReceivingProblem } from "../receiving-details";
import { receiveDelivery } from "./actions";
import { QuickAddProductForm } from "./quick-add-product-form";
import { ReceivingDetailsFields } from "./receiving-details-fields";
import { StationFrame } from "../station-frame";
import styles from "../station-frame.module.css";
import { StationReceipt, StationReviewHeading, StationReviewLines } from "../station-summary";

const panel = "min-w-0 space-y-4 rounded-xl border border-border bg-card p-5 shadow-sm";
const limit = 50;
type Draft = { branch: string; lines: DeliveryLine[]; request: string; details: ReceivingDetails };
type Problem = { product?: string; message: string };
type Step = "entry" | "add-product" | "review" | "done";

export default function ReceiveStockForm({ slug, branches, products, canManage, suppliers }: {
  slug: string;
  branches: PickerData["branches"];
  products: PickerProduct[];
  canManage: boolean;
  suppliers: string[];
}) {
  const [branch, setBranch] = useState(branches.length === 1 ? branches[0].id : "");
  const [details, setDetails] = useState(emptyReceivingDetails);
  const [setup, setSetup] = useState(true);
  const [configured, setConfigured] = useState(false);
  const [lines, setLines] = useState<StockLine[]>([]);
  const [options, setOptions] = useState<PickerProduct[] | null>(null);
  const [query, setQuery] = useState("");
  const [step, setStep] = useState<Step>("entry");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [deliveryId, setDeliveryId] = useState("");
  const [problem, setProblem] = useState<Problem | null>(null);
  const [detailsProblem, setDetailsProblem] = useState<ReceivingProblem | null>(null);
  const [setupError, setSetupError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [canEdit, setCanEdit] = useState(true);
  const [saving, setSaving] = useState(false);
  const [addedProducts, setAddedProducts] = useState<PickerProduct[]>([]);
  const locked = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const [previousSetup, setPreviousSetup] = useState<{ branch: string; details: typeof details } | null>(null);

  const availableProducts = products.concat(addedProducts.filter((added) => !products.some((item) => item.id === added.id)));
  const selected = new Set(lines.map((line) => line.product.id));
  const selectedBranch = branches.find((item) => item.id === branch);
  const validated = prepareReceivingDetails(details);
  const description = "details" in validated ? describeReceivingDetails(validated.details) : "";
  const home = `/company/${slug}/operations/hq-station`;
  const summary = <><strong>{selectedBranch?.name}</strong>{description && ` · ${description}`}</>;


  useEffect(() => {
    if (step === "review" || step === "done") heading.current?.focus();
  }, [step]);

  function continueToItems(value = details) {
    if (!selectedBranch) {
      setSetupError("Choose a branch for this delivery.");
      document.getElementById("receive-branch")?.focus();
      return;
    }
    const result = prepareReceivingDetails(value);
    if ("field" in result) {
      setDetailsProblem(result);
      requestAnimationFrame(() => document.getElementById(`receiving-${result.field}`)?.focus());
      return;
    }
    setConfigured(true);
    setPreviousSetup(null);
    setSetup(false);
  }

  function returnToDelivery(added?: CatalogProduct) {
    if (added) {
      const product: PickerProduct = {
        ...added, category: "Other products", section: "Other products", section_order: 10000, caption: null, units: [],
      };
      setAddedProducts((items) => items.concat(product));
      setQuery("");
      setOptions([product]);
    }
    setStep("entry");
  }

  function addLine(line: StockLine) {
    if (!selected.has(line.product.id) && lines.length >= limit) {
      setOptions(null);
      setProblem({ message: "This delivery can hold up to 50 products." });
      return;
    }
    setLines((current) => selected.has(line.product.id)
      ? current.map((item) => item.product.id === line.product.id ? line : item)
      : current.concat(line));
    setOptions(null);
    setProblem(null);
  }

  function review() {
    if (!lines.length || !selectedBranch || !("details" in validated)) return;
    setSubmitError("");
    setCanEdit(true);
    setDraft({
      branch, lines: lines.map(({ product, entries }) => ({ product: product.id, entries })),
      request: crypto.randomUUID(), details: validated.details,
    });
    setStep("review");
  }

  async function save() {
    if (locked.current || !draft) return;
    locked.current = true;
    setSaving(true);
    setCanEdit(false);
    setSubmitError("");
    try {
      const result = await receiveDelivery(slug, draft);
      if ("error" in result) {
        const line = lines.find((item) => item.product.id === result.product);
        if (result.field) {
          setDetailsProblem({ field: result.field, message: result.error });
          setSetup(true);
          setStep("entry");
        } else if (line) {
          setProblem({ product: line.product.id, message: result.error });
          setStep("entry");
        } else {
          setSubmitError(result.error);
          setCanEdit(!result.retry);
        }
      } else {
        setDeliveryId(result.delivery.id);
        setStep("done");
      }
    } catch {
      setSubmitError("We could not confirm the delivery. Try saving again.");
    } finally {
      locked.current = false;
      setSaving(false);
    }
  }

  if (step === "entry") return <>
    {setup && <StationDialog title="Receive Stock" onDismiss={previousSetup ? () => {
      setBranch(previousSetup.branch); setDetails(previousSetup.details); setSetupError(""); setDetailsProblem(null);
      setPreviousSetup(null); setSetup(false);
    } : undefined}>
      <form onSubmit={(event: FormEvent<HTMLFormElement>) => { event.preventDefault(); continueToItems(); }} noValidate className="space-y-4">
        {branches.length === 1 ? <p><strong>Branch</strong> · {selectedBranch?.name}</p> : (
          <label className="block space-y-1 font-medium">
            <span>Branch</span>
            <select id="receive-branch" className={stationControl} value={branch} aria-invalid={!!setupError}
              onChange={(event) => { setBranch(event.target.value); setSetupError(""); }}>
              <option value="">Choose a branch</option>
              {branches.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
        )}
        {setupError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{setupError}</p>}
        <ReceivingDetailsFields value={details} problem={detailsProblem} suppliers={suppliers}
          onChange={(value) => { setDetails(value); setDetailsProblem(null); }}
          onPaperless={(value) => { setDetails(value); setDetailsProblem(null); continueToItems(value); }} />
        <div className="flex flex-wrap justify-end gap-2">
          {!configured && <Link href={`/company/${slug}/operations/hq-station`}
            className={stationSecondary + " inline-flex items-center !text-inherit"}>Back to HQ Station</Link>}
          {details.source && details.document && <button className={stationPrimary}>Choose items</button>}
        </div>
      </form>
    </StationDialog>}

    {configured && <StationFrame home={home} title="Receive stock" summary={summary}
      change={<button type="button" aria-label="Change delivery details" className={stationSecondary} onClick={() => {
          setPreviousSetup({ branch, details }); setSetup(true);
        }}>Change</button>}
      actions={<>
        {options && <span className="self-center text-sm">Add or cancel the current item first.</span>}
        {!lines.length && !options && <span className="self-center text-sm">Choose an item and enter its quantity.</span>}
        <button type="button" className={stationPrimary + " w-full sm:w-auto"} disabled={!lines.length || !!options} onClick={review}>Review</button>
      </>}>
      <div className={styles.panels}>
        <section className={styles.panel + " " + styles.picker} aria-labelledby="receive-picker">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="receive-picker" className="text-lg font-semibold">Pick products</h2>
            {canManage && lines.length < limit && <button type="button" className="min-h-11 rounded-lg px-2 text-sm font-medium underline underline-offset-4"
              onClick={() => setStep("add-product")}>Add missing product</button>}
          </div>
          <ProductPicker products={availableProducts} lines={lines} query={query} setQuery={setQuery} onSelect={setOptions} />
        </section>
        <section className={styles.panel + " " + styles.selected} aria-labelledby="selected-stock">
          <SelectedStock lines={lines} error={problem?.message} errorProduct={problem?.product}
            onEdit={(product) => setOptions([product])}
            onRemove={(id) => { setLines((current) => current.filter((line) => line.product.id !== id)); setProblem(null); }} />
        </section>
      </div>
    </StationFrame>}
    {configured && options && <StationQuantity options={options} initial={lines}
      onAdd={addLine} onDismiss={() => setOptions(null)} />}
  </>;

  if (step === "review") return <StationFrame home={home} title="Receive stock" summary={summary}
    actions={<>
      {canEdit && <button type="button" className={stationSecondary} onClick={() => setStep("entry")}>Edit delivery</button>}
      <button type="button" className={stationPrimary} disabled={saving} onClick={save}>
        {saving ? "Saving…" : submitError && !canEdit ? "Try saving again" : "Save delivery"}
      </button>
    </>}>
    <div className={styles.review}>
      <section className={styles.panel + " " + styles.reviewContents} aria-label="Review incoming stock">
        <StationReviewHeading heading={heading} title={`Adding stock to ${selectedBranch?.name ?? "branch"}`}
          context={draft && describeReceivingDetails(draft.details)} />
        {submitError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{submitError}</p>}
        <div className={styles.list} tabIndex={0}>
          {draft?.details.notes && <p className="whitespace-pre-wrap break-words text-sm">{draft.details.notes}</p>}
          <StationReviewLines lines={lines} />
        </div>
      </section>
    </div>
  </StationFrame>;

  if (step === "add-product") return <section className={panel + " mx-auto max-w-2xl"}>
    <QuickAddProductForm slug={slug} onAdded={returnToDelivery} onCancel={() => returnToDelivery()} />
  </section>;

  return <StationReceipt heading={heading} title="Stock received" reference={deliveryId} home={home}
    next={<button type="button" className={stationSecondary} onClick={() => {
      setLines([]); setDraft(null); setDeliveryId(""); setDetails(emptyReceivingDetails); setOptions(null); setQuery("");
      setDetailsProblem(null); setBranch(branches.length === 1 ? branches[0].id : "");
      setConfigured(false); setSetup(true); setStep("entry");
    }}>Bagong delivery</button>}>
      <p className="font-semibold">{selectedBranch?.name}</p>
      {draft && <div className="space-y-1">
        <p>{describeReceivingDetails(draft.details)}</p>
        {draft.details.notes && <p className="whitespace-pre-wrap break-words text-sm">{draft.details.notes}</p>}
      </div>}
      <StationReviewLines lines={lines} />
  </StationReceipt>;
}
