"use client";

import { useId, useRef, useState } from "react";
import { StationDialog, stationControl, stationPrimary, stationSecondary } from "./station-dialog";
import type { PickerProduct } from "./types";
import { packSizeLabel, pickerCardLabel, pickerVariantLabel } from "./catalog-guide";
import styles from "./station-frame.module.css";

import { countingTotal, progressLabel, describeAvailable, formatNetKg, formatUnitLabel, netWeightLabel, parseNetKg, productUnits, quantityParts, type StockAvailability, type StockLine } from "./quantity-format";
export { describeAvailable, formatStockQuantity, formatUnitLabel, productUnits, showQuantities } from "./quantity-format";
export type { StockAvailability, StockLine } from "./quantity-format";

const number = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 3 });

export function StationQuantity({ options, initial, stock, quantityPrompt, amountOnly = false, delivery = false, count = false, captureWeight = false, onAdd, onDismiss }: {
  options: PickerProduct[];
  initial: StockLine[];
  stock?: StockAvailability;
  quantityPrompt?: string;
  amountOnly?: boolean;
  delivery?: boolean;
  count?: boolean;
  captureWeight?: boolean;
  onAdd: (line: StockLine) => void;
  onDismiss: () => void;
}) {
  const [product, setProduct] = useState<PickerProduct | null>(() => {
    const option = options[0];
    return options.length === 1 && (amountOnly || !stock || (stock.get(option.id)?.quantity ?? 0) > 0) ? option : null;
  });
  const [entries, setEntries] = useState(initial.find((line) => line.product.id === product?.id)?.entries ?? {});
  const [weights, setWeights] = useState<string[]>(() =>
    initial.find((line) => line.product.id === product?.id)?.boxWeightsG?.map((grams) => String(grams / 1000)) ?? []);
  const [origin, setOrigin] = useState(() => initial.find((line) => line.product.id === product?.id)?.unweighedBoxes?.toString() ?? "");
  const [countWeight, setCountWeight] = useState(() => {
    const grams = initial[0]?.countedWeightG;
    return grams === undefined ? "" : String(grams / 1000);
  });
  const [active, setActive] = useState(product ? productUnits(product)[0].code : "");
  const [extraUnit, setExtraUnit] = useState("");
  const [problem, setProblem] = useState<{ code?: string; message: string } | null>(null);
  const fields = useRef(new Map<string, HTMLInputElement>());
  const id = useId();
  const units = product ? productUnits(product) : [];
  const extraUnits = units.length > 3 ? units.slice(2, -1) : [];
  const visibleUnits = extraUnits.length
    ? units.filter((_, index) => index < 2 || index === units.length - 1)
    : units;
  const activeUnit = units.find((unit) => unit.code === active);
  const weightIndex = active.startsWith("weight-") ? Number(active.slice(7)) : -1;
  const tracking = captureWeight ? product?.boxWeight : undefined;
  const measureCount = count && product?.boxWeight?.mode === "variable";
  const mixedStock = !!stock && tracking?.mode === "variable" && !!tracking.pending_boxes && !!tracking.known_g;
  const boxCount = units.reduce((count, unit) => count + Number(entries[unit.code] || 0) * (unit.factor ?? 1), 0);
  const validBoxCount = Number.isInteger(boxCount) && boxCount > 0 && boxCount <= 1_000_000;
  const shownWeights = validBoxCount ? Math.min(boxCount, Math.max(4, weights.length + 1)) : 0;
  const grams = weights.slice(0, boxCount).map(boxGrams);
  const totalGrams = grams.reduce<number>((sum, weight) => sum + (weight ?? 0), 0);

  function boxGrams(value: string | undefined) {
    if (!value || !/^\d{1,5}(?:\.\d{1,3})?$/.test(value) || Number(value) <= 0) return null;
    return Math.round(Number(value) * 1000);
  }
  const conversion = units.filter((unit) => (unit.factor ?? 1) > 1)
    .map((unit) => `1 ${unit.label} = ${number.format(unit.factor ?? 1)} ${product?.unit}`).join(" · ");
  const first = options[0];
  const mode = first.card_by;
  const cardLabel = mode && pickerCardLabel(mode, first.section, first);
  const choiceTitle = options.length > 1 ? [first.section, mode === "item" ? "" : cardLabel || first.caption].filter(Boolean).join(" · ") : first.name;
  const choiceHeading = mode ? "Choose a variant" : "Choose a brand";
  const hasChoices = options.length > 1 && !amountOnly;
  const editing = initial.some((line) => line.product.id === product?.id);

  function choose(option: PickerProduct) {
    const firstUnit = productUnits(option)[0].code;
    if (product?.id !== option.id) {
      setProduct(option);
      const line = initial.find((item) => item.product.id === option.id);
      setEntries(line?.entries ?? {});
      setOrigin(line?.unweighedBoxes?.toString() ?? "");
      setWeights(line?.boxWeightsG?.map((grams) => String(grams / 1000)) ?? []);
      setProblem(null);
      setExtraUnit("");
    }
    setActive(firstUnit);
    requestAnimationFrame(() => fields.current.get(firstUnit)?.focus({ preventScroll: true }));
  }

  function change(code: string, value: string) {
    setEntries((current) => ({ ...current, [code]: value }));
    setProblem(null);
  }

  function setWeight(index: number, value: string) {
    setWeights((previous) => Array.from({ length: Math.max(previous.length, index + 1) },
      (_, offset) => offset === index ? value : previous[offset] ?? ""));
    setProblem(null);
  }

  function focusBox(index: number) {
    requestAnimationFrame(() => fields.current.get(`weight-${index}`)?.focus());
  }

  function press(key: string) {
    const value = (active === "count-weight" ? countWeight : weightIndex >= 0 ? weights[weightIndex] : entries[active]) ?? "";
    if (key === "." && value.includes(".")) return;
    const next = key === "Backspace" ? value.slice(0, -1) : key === "." && !value ? "0." : value + key;
    if (active === "count-weight") {
      setCountWeight(next);
      setProblem(null);
    } else if (weightIndex >= 0) setWeight(weightIndex, next);
    else change(active, next);
  }

  function add(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!product) return;
    const amounts: Record<string, string> = {};
    let total = 0;
    for (const unit of units) {
      const value = entries[unit.code]?.trim();
      if (!value || (!count && /^0+(?:\.0{1,3})?$/.test(value))) continue;
      if (!/^\d{1,7}(?:\.\d{1,3})?$/.test(value) || (unit.whole && !Number.isInteger(Number(value)))) {
        setProblem({ code: unit.code, message: unit.whole ? `Enter a whole number for ${unit.label}.` : "Enter an amount with up to 3 decimal places." });
        if (extraUnits.some((extra) => extra.code === unit.code)) setExtraUnit(unit.code);
        requestAnimationFrame(() => fields.current.get(unit.code)?.focus());
        return;
      }
      amounts[unit.code] = value;
      total += Number(value) * (unit.factor ?? 1);
    }
    if (((!amountOnly || count) && !Object.keys(amounts).length) || total > 1_000_000) {
      setProblem({ message: total > 1_000_000 ? "Enter a smaller amount." : "Enter at least one quantity." });
      fields.current.get(units[0].code)?.focus();
      return;
    }
    if (Math.abs(total * 1000 - Math.round(total * 1000)) > 0.000001) {
      setProblem({ message: "Choose an amount that converts to at most 3 decimal places." });
      return;
    }
    if (stock && total - (stock.get(product.id)?.quantity ?? 0) > 0.000001) {
      setProblem({ message: `${describeAvailable(product, stock)} at this branch. Enter a smaller quantity.` });
      return;
    }
    if (tracking && !validBoxCount) {
      setProblem({ message: "Enter a whole number of boxes for weight tracking." });
      return;
    }
    if (tracking?.mode === "variable") {
      const missing = grams.findIndex((weight) => weight === null);
      if (missing >= 0 || grams.length !== boxCount) {
        const index = missing >= 0 ? missing : grams.length;
        setProblem({ code: `weight-${index}`, message: `Enter the actual net kg for box ${index + 1}.` });
        focusBox(index);
        return;
      }
    }
    if (mixedStock) {
      const old = Number(origin);
      const pending = tracking.pending_boxes!;
      if (!origin || (origin !== "unknown" && (!Number.isInteger(old) || old < 0 || old > Math.min(pending, boxCount)
        || boxCount - old > (stock.get(product.id)?.quantity ?? 0) - pending))) {
        setProblem({ message: "Check how many boxes came from unweighed stock." });
        return;
      }
    }
    const measured = count && product.boxWeight?.fixed_g ? total * product.boxWeight.fixed_g : measureCount && countWeight.trim() ? parseNetKg(countWeight) : undefined;
    if (measured === null || (measured !== undefined && (measured === 0) !== (total === 0))) {
      setProblem({ code: "count-weight", message: "Enter net kg for the whole count. Use zero kg only when no boxes were counted." });
      fields.current.get("count-weight")?.focus();
      return;
    }
    onAdd({ product, entries: amounts, ...(tracking?.mode === "variable" ? { boxWeightsG: grams as number[] } : {}),
      ...(mixedStock && origin !== "unknown" ? { unweighedBoxes: Number(origin) } : {}),
      ...(measured === undefined ? {} : { countedWeightG: measured }) });
  }

  return <StationDialog title={choiceTitle} subtitle={hasChoices ? undefined : stockVariant(first) || first.brand || first.unit}
    onDismiss={onDismiss} quantity anchorKeypad={!amountOnly && !measureCount && !(captureWeight && options.some((option) => option.boxWeight))}>
    <div className="hq-quantity-layout">
      {hasChoices && <section aria-label={choiceHeading} className="hq-quantity-context" tabIndex={0}>
        <h3 className="sr-only sm:not-sr-only sm:mb-2 sm:font-semibold">{choiceHeading}</h3>
        <div className="hq-quantity-options">
          {options.map((option) => {
            const unavailable = Boolean(stock && !(Number(stock.get(option.id)?.quantity) > 0));
            return <button key={option.id} type="button" disabled={unavailable}
              aria-pressed={product?.id === option.id} onClick={() => choose(option)}
              className="hq-choice min-h-12 rounded-lg border border-border px-3 py-2 text-left disabled:opacity-60">
              <span className="flex justify-between gap-2 font-semibold">
                <span className="min-w-0 break-words">{mode ? pickerVariantLabel(mode,option)
                  : option.brand || option.name}</span>
                {product?.id === option.id && <span aria-hidden="true">✓</span>}
              </span>
              {stock && <span className="text-sm">{describeAvailable(option, stock)}</span>}
            </button>;
          })}
        </div>
      </section>}
      <form noValidate onSubmit={add} className="hq-quantity-editor">
        <h3 className="truncate font-semibold">{quantityPrompt ?? (stock ? "How much are you sending?" : "How much did you receive?")}</h3>
        <div className="hq-quantity-fields">{product ? <div className={"grid gap-2 " + (units.length > 1 ? "grid-cols-3" : "")}>
          {visibleUnits.map((unit) => <label key={unit.code} className="min-w-0 space-y-1">
            <span className="block text-sm font-medium capitalize">{formatUnitLabel(unit.label, 1)}</span>
            <input ref={(field) => { if (field) fields.current.set(unit.code, field); else fields.current.delete(unit.code); }}
              data-dialog-initial-focus={active === unit.code ? "" : undefined}
              className={stationControl + " text-right text-xl tabular-nums" + (active === unit.code ? " ring-2 ring-current" : "")}
              placeholder="0" inputMode="none" autoComplete="off" value={entries[unit.code] ?? ""}
              aria-invalid={problem?.code === unit.code} aria-describedby={problem ? id : undefined}
              onFocus={() => setActive(unit.code)} onClick={() => setActive(unit.code)}
              onChange={(event) => change(unit.code, event.target.value)} />
          </label>)}
          {extraUnits.length > 0 && <div className="col-span-3 grid grid-cols-2 gap-2">
            <label className="text-sm font-medium">More units
              <select className={stationControl} value={extraUnit} onChange={(event) => {
                const code = event.target.value;
                setExtraUnit(code); setProblem(null);
                setActive(code || visibleUnits[0].code);
                requestAnimationFrame(() => fields.current.get(code || visibleUnits[0].code)?.focus({ preventScroll: true }));
              }}>
                <option value="">Choose unit</option>
                {extraUnits.map((unit) => <option key={unit.code} value={unit.code}>{formatUnitLabel(unit.label, 1)}{entries[unit.code] ? ` · ${entries[unit.code]}` : ""}</option>)}
              </select>
            </label>
            {extraUnit && <label className="text-sm font-medium">
              {extraUnits.find((unit) => unit.code === extraUnit)?.label}
              <input ref={(field) => { if (field) fields.current.set(extraUnit, field); else fields.current.delete(extraUnit); }}
                className={stationControl + " text-right text-xl tabular-nums" + (active === extraUnit ? " ring-2 ring-current" : "")}
                data-dialog-initial-focus={active === extraUnit ? "" : undefined}
                placeholder="0" inputMode="none" autoComplete="off" value={entries[extraUnit] ?? ""}
                aria-invalid={problem?.code === extraUnit} aria-describedby={problem ? id : undefined}
                onFocus={() => setActive(extraUnit)} onChange={(event) => change(extraUnit, event.target.value)} />
            </label>}
          </div>}
        </div> : <input aria-label="Quantity" className={stationControl} placeholder={choiceHeading} disabled />}</div>
        {count && product?.boxWeight?.fixed_g && <p>Counted net weight · {formatNetKg(boxCount * product.boxWeight.fixed_g)}</p>}
        {measureCount && <label className="block text-sm font-semibold">
          Counted net kg (optional)
          <input className={stationControl} inputMode="none" value={countWeight} maxLength={15}
            aria-invalid={problem?.code === "count-weight"}
            ref={(input) => { if (input) fields.current.set("count-weight", input); else fields.current.delete("count-weight"); }}
            onFocus={() => setActive("count-weight")} onChange={(event) => { setCountWeight(event.target.value); setProblem(null); }} />
        </label>}
        {tracking?.mode === "fixed" && tracking.fixed_g && <p className="text-sm">
          Fixed weight · {formatNetKg(tracking.fixed_g)} per box
          {validBoxCount ? ` · ${formatNetKg(boxCount * tracking.fixed_g)} total` : ""}
        </p>}
        {tracking?.mode === "variable" && validBoxCount && <fieldset className="min-w-0 space-y-2">
          <legend className="font-semibold">Actual net weight per box</legend>
          {mixedStock && <div className="space-y-2 rounded-lg bg-muted p-3">
            <p>{progressLabel(tracking)}</p>
            <label className="block">Boxes from unweighed stock
              <select className={stationControl} value={Number(origin) > 0 && Number(origin) < boxCount ? "mixed" : origin} onChange={(e) => { setOrigin(e.target.value); setProblem(null); }}>
                <option value="">Choose stock source</option>
                <option value="0">Weighed stock only</option>
                <option value={boxCount}>All {boxCount} from unweighed stock</option>
                {boxCount > 1 && <option value="mixed">Mixed · enter number</option>}
                <option value="unknown">Not sure</option>
              </select>
            </label>
            {(origin === "mixed" || (Number(origin) > 0 && Number(origin) < boxCount)) &&
              <label className="block">Unweighed boxes first
                <input className={stationControl} type="number" step={1} min={1} max={boxCount - 1}
                  value={origin === "mixed" ? "" : origin} onChange={(e) => setOrigin(e.target.value || "mixed")} />
              </label>}
            {origin === "unknown" && <p>Remaining boxes will need weight verification.</p>}
          </div>}
          <div className="grid max-h-44 grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-4">
            {Array.from({ length: shownWeights }, (_, index) => {
              const key = `weight-${index}`;
              return <label key={key} className="min-w-0 text-sm">
                Box {index + 1}{mixedStock && origin && Number.isInteger(Number(origin)) ? index < Number(origin) ? " · unweighed" : " · weighed" : ""} · kg
                <input ref={(field) => { if (field) fields.current.set(key, field); else fields.current.delete(key); }}
                  className={stationControl + " text-right tabular-nums"} inputMode="none" autoComplete="off"
                  value={weights[index] ?? ""} onFocus={() => setActive(key)}
                  aria-invalid={problem?.code === key}
                  onChange={(event) => setWeight(index, event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && index + 1 < boxCount) {
                      event.preventDefault();
                      if (boxGrams(weights[index])) focusBox(index + 1);
                    }
                  }} />
              </label>;
            })}
          </div>
          <p className="text-sm" aria-live="polite">{grams.filter(Boolean).length} of {boxCount} weighed · {formatNetKg(totalGrams)} total</p>
          {weightIndex >= 0 && weightIndex + 1 < boxCount && <button type="button" className={stationSecondary}
            disabled={!boxGrams(weights[weightIndex])} onClick={() => focusBox(weightIndex + 1)}>Next box</button>}
        </fieldset>}
        {(problem || (product && stock) || conversion) && <div className="hq-quantity-hints">
          {problem ? <p id={id} role="alert" className="text-sm text-red-700 dark:text-red-300">{problem.message}</p> :
            <>{product && stock && <p className="text-sm">{describeAvailable(product, stock)}</p>}
            {conversion && <p className="text-sm">{conversion}</p>}</>}
        </div>}
        <div className="hq-quantity-keys" role="group" aria-label="Quantity keypad">
          {["1","2","3","4","5","6","7","8","9",".","0","Backspace"].map((key) => <button type="button" key={key}
            className={stationSecondary + " text-lg font-semibold disabled:opacity-40"}
            aria-label={key === "Backspace" ? "Delete last digit" : undefined}
            disabled={(weightIndex < 0 && !activeUnit && active !== "count-weight") || (key === "." && activeUnit?.whole)} onClick={() => press(key)}>
            {key === "Backspace" ? "⌫" : key}
          </button>)}
        </div>
        <div className="hq-quantity-actions sticky bottom-0 z-10 flex gap-2 bg-card">
          <button type="button" className={stationSecondary} onClick={onDismiss}>Back</button>
          <button className={stationPrimary + " flex-1"} disabled={!product}>
            {count ? "Review count" : delivery ? (editing ? "Update quantity" : "Add to delivery") : "OK"}
          </button>
        </div>
      </form>
    </div>
  </StationDialog>;
}

function stockVariant(product: PickerProduct) {
  return product.caption?.trim() || (product.section !== product.category ? product.section : "");
}

export function StockProductLabel({ product, emphasizeVariant = false, compactReceipt = false }: {
  product: PickerProduct; emphasizeVariant?: boolean; compactReceipt?: boolean;
}) {
  const description = stockVariant(product);
  const normalize = (value: string) => value.toLowerCase().replace(/\s/g, "");
  const variant = compactReceipt ? description.split(" · ").filter((part) => {
    const detail = part.replace(/\s+(?:pack|box|sack)$/i, "");
    return !normalize(product.name).includes(normalize(detail));
  }).join(" · ") : description;
  return <div className="min-w-0">
    <strong className="block break-words">{product.name}</strong>
    {variant && <p className={"break-words text-sm" + (emphasizeVariant ? " font-semibold" : "")}>{variant}</p>}
  </div>;
}

export function SelectedStock({ lines, error, errorProduct, onEdit, onRemove, onReview, quantityOpen, context }: {
  lines: StockLine[];
  error?: string;
  errorProduct?: string;
  onEdit: (product: PickerProduct) => void;
  onRemove: (id: string) => void;
  onReview: () => void;
  quantityOpen: boolean;
  context?: { title?: string; summary?: string; change?: { label: string; onClick: () => void } };
}) {
  return <>
    <div className="flex items-baseline justify-between gap-2">
      <h2 id="selected-stock" className="text-lg font-semibold">Draft receipt</h2>
      <span className="text-sm">{lines.length} {lines.length === 1 ? "item" : "items"}</span>
    </div>
    {context && <div className={styles.draftContext}>
      <div>
        {context.title && <p className={styles.draftRoute}>{context.title}</p>}
        {context.summary && <p className="text-sm text-muted-foreground">{context.summary}</p>}
      </div>
      {context.change && <button type="button" aria-label={context.change.label}
        className={stationSecondary} onClick={context.change.onClick}>Change</button>}
    </div>}
    {!lines.length && <p className="text-sm text-muted-foreground">Tap a product and enter a quantity to add it here.</p>}
    {lines.length > 0 && <div className={styles.draftReceiptColumns + " border-y border-border py-2 text-sm font-semibold"} aria-hidden="true">
      <span>Item</span><span className="text-right">Quantity</span>
    </div>}
    {error && !errorProduct && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
    <ul className={styles.list + " divide-y divide-border"} aria-label="Items on the draft receipt" tabIndex={lines.length ? 0 : undefined}>
      {lines.map((line) => {
        const variant = stockVariant(line.product);
        const label = variant ? `${line.product.name}, ${variant}` : line.product.name;
        const parts = quantityParts(line);
        const weight = netWeightLabel(line) ?? countingTotal(line);
        const amount = [parts.join(" + "), weight].filter(Boolean).join(" · ");
        return <li key={line.product.id} className="py-2">
          <div className={styles.draftReceiptColumns + " items-center"}>
            {line.product.group_id && line.product.brand && line.product.form ? <div className="min-w-0 break-words">
              <strong className="block">{line.product.section}</strong>
              <p className="text-sm">{[line.product.brand, line.product.form,
                line.product.pack_size && line.product.pack_unit && packSizeLabel(line.product)].filter(Boolean).join(" · ")}</p>
            </div> : <StockProductLabel product={line.product} compactReceipt />}
            <button type="button" aria-label={`Edit ${label}, ${amount}`}
              className={styles.draftQuantity + " min-h-11 min-w-0 break-words rounded-lg border border-border px-2 py-1 text-right text-sm font-semibold tabular-nums"}
              onClick={() => onEdit(line.product)}>
              <span className="grid gap-0.5">
                {parts.map((part, index) => <span key={index}>{part}</span>)}
                {weight && <span>{weight}{netWeightLabel(line) ? ' net' : ' total'}</span>}
              </span>
              <span aria-hidden="true">▾</span>
            </button>
            <button type="button" className="min-h-11 min-w-11 rounded-lg text-xl opacity-65 hover:bg-black/5 hover:opacity-100"
              aria-label={`Remove ${label}`} title={`Remove ${label}`}
              onClick={() => onRemove(line.product.id)}>×</button>
          </div>
          {error && errorProduct === line.product.id && <p role="alert" className="px-2 text-sm text-red-700 dark:text-red-300">{error}</p>}
        </li>;
      })}
    </ul>
    <div className={styles.draftFooter}>
      <button type="button" className={stationPrimary + " w-full"} disabled={!lines.length || quantityOpen}
        onClick={onReview}>{lines.length ? `Review · ${lines.length} ${lines.length === 1 ? "item" : "items"}` : "Review"}</button>
    </div>
  </>;
}
