"use client";

import { useEffect, useRef, useState } from "react";
import { StationDialog, stationPrimary, stationSecondary } from "@/app/company/[slug]/operations/station-dialog";
import { StationQuantity, type StockLine } from "@/app/company/[slug]/operations/station-quantity";
import { formatNetKg, quantityParts } from "@/app/company/[slug]/operations/quantity-format";
import type { PickerProduct } from "@/app/company/[slug]/operations/types";
import type { PairedCountItem } from "@/lib/db.types";
import { loadDeviceCount, submitDeviceCount } from "./actions";
import { OperatorFields } from "./operator-fields";

export function CountHere({ product, branch, slug, close }: {
  product: PickerProduct; branch: string; slug: string; close: () => void;
}) {
  const [config, setConfig] = useState<PairedCountItem | null>();
  const [readError, setReadError] = useState(false);
  useEffect(() => {
    let active = true;
    void loadDeviceCount(slug, product.id).then((data) => {
      if (active) setConfig(data);
    }).catch(() => {
      if (active) setReadError(true);
    });
    return () => { active = false; };
  }, [slug, product.id]);

  if (config?.status === "ready") {
    return <CountDraft product={{ ...product, unit: config.unit, units: config.units }}
      config={config} branch={branch} slug={slug} close={close} />;
  }
  return <StationDialog title="Count here" subtitle={product.name + " · " + branch} onDismiss={close}>
    {readError ? <p role="alert">Could not open this count. Close and try again.</p>
      : config?.status === "forbidden" ? <p>Ask the workspace owner to enable Count stock for staff at this branch.</p>
      : config?.status === "mixed" ? <p>Stock is recorded in mixed units. Ask the inventory manager to review the units.</p>
      : config === null ? <p>This item is unavailable to count on this device.</p>
      : <p role="status">Opening count…</p>}
  </StationDialog>;
}

function CountDraft({ product, config, branch, slug, close }: {
  product: PickerProduct; config: Extract<PairedCountItem, { status: "ready" }>;
  branch: string; slug: string; close: () => void;
}) {
  const [draft, setDraft] = useState<StockLine>();
  const [step, setStep] = useState<"quantity" | "confirm" | "saved">("quantity");
  const [request, setRequest] = useState(() => crypto.randomUUID());
  const [employee, setEmployee] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);

  async function submit() {
    if (!draft || !employee || pin.length !== 6 || inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError("");
    const entries = Object.fromEntries(config.units.flatMap(({ code, factor, whole }) => {
      const amount = draft.entries[code];
      return amount ? [[code, { amount, factor, whole }] as const] : [];
    }));
    try {
      const result = await submitDeviceCount(slug, employee, pin, {
        p_count: request, p_product: product.id, p_unit: config.unit, p_expected: config.expected,
        p_entries: { ...entries, ...(draft.countedWeightG === undefined ? {} : { net_weight_g: draft.countedWeightG }) },
      });
      if ("saved" in result) setStep("saved");
      else setError(result.error);
    } catch {
      setError("Could not confirm the count. Try again with the same count.");
    } finally {
      setPin("");
      setPending(false);
      inFlight.current = false;
    }
  }

  if (step === "quantity") return <StationQuantity key="quantity" options={[product]} initial={draft ? [draft] : []}
    quantityPrompt="How much is on hand?" count onDismiss={close} onAdd={(line) => {
      setDraft(line);
      setError("");
      setStep("confirm");
    }} />;
  if (step === "saved") return <StationDialog key="saved" title="Count sent for review" subtitle={product.name + " · " + branch} onDismiss={close}>
    <p role="status" className="mb-4">An inventory manager can review this count. The stock balance updates after approval.</p>
    <button type="button" className={stationPrimary} onClick={close}>Done</button>
  </StationDialog>;

  return <StationDialog key="confirm" title="Confirm count" subtitle={product.name + " · " + branch}
    onDismiss={() => { if (!inFlight.current) close(); }}>
    <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <div className="rounded-xl border border-border bg-muted p-3">
        <p>Counted on hand</p>
        <p className="text-xl font-semibold">{draft && quantityParts(draft).join(" + ")}
          {draft?.countedWeightG !== undefined && ` · ${formatNetKg(draft.countedWeightG)} net`}</p>
      </div>
      <OperatorFields people={config.people} employee={employee} setEmployee={setEmployee}
        label="Who counted the stock?" pin={pin} setPin={setPin} pending={pending} />
      {error && <p role="alert" className="text-red-700 dark:text-red-300">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={stationSecondary} disabled={pending} onClick={() => {
          setPin("");
          setRequest(crypto.randomUUID());
          setStep("quantity");
        }}>Edit quantity</button>
        <button className={stationPrimary} disabled={pending || !employee || pin.length !== 6}>
          {pending ? "Submitting…" : "Submit for review"}
        </button>
      </div>
    </form>
  </StationDialog>;
}
