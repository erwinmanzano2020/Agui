import type { PlanningGroup, PlanningProduct, PlanningWeights } from "@/lib/db.types";
import type { PickerProduct } from "../types";
import { formatUnitLabel } from "../quantity-format";
import { addPlanningDays, projectCoverage } from "./forecast";

export type Member = { item: PlanningProduct; catalog?: PickerProduct };

function kilograms(unit: string) {
  const label = unit.trim().toLowerCase();
  if (/^(kgs?|kilos?|kilograms?)$/.test(label)) return 1;
  if (/^(g|grams?)$/.test(label)) return 0.001;
  return null;
}

export function summarizePlanning(members: Member[], group: PlanningGroup | undefined, today: string,
  weights: PlanningWeights = {}, allowOverview = false,
  leadOverrides: Record<string, number> = {}, withinCard = false) {
  const hasWeight = members.some(({ item }) => !!weights[item.id]);
  const convertible = members.every(({ item }) => weights[item.id] || kilograms(item.unit) !== null);
  const countFallback = group?.basis !== "kg" && hasWeight && members.every(({ item }) =>
    formatUnitLabel(item.unit, 1) === "box" && weights[item.id] && !item.mixed)
    && (members.length === 1 || members.every(({ item }) => weights[item.id]?.fixedKg === weights[members[0].item.id]?.fixedKg))
    && members.some(({ item }) => weights[item.id].availableKg === null || weights[item.id].dailyKg === null);
  const useKg = !countFallback && (group?.basis === "kg" || (group?.basis !== "count" && convertible && (hasWeight || members.length > 1)));
  const unit = useKg ? "kg" : members[0].item.unit;
  const packKeys = new Set(members.map(({ catalog }) =>
    JSON.stringify([catalog?.pack_size ?? null, catalog?.pack_unit?.trim().toLowerCase() ?? "", catalog?.pack_format?.trim().toLowerCase() ?? ""])));
  const sameWeight = new Set(members.map(({ item }) => weights[item.id]?.fixedKg ?? null));
  const compatible = useKg ? convertible : packKeys.size === 1
    && (countFallback || !hasWeight || members.length === 1 || sameWeight.size === 1 && !sameWeight.has(null))
    && members.every(({ item }) => !item.mixed && formatUnitLabel(item.unit, 1) === formatUnitLabel(unit, 1));
  const pooled = members.length === 1 || !!group?.substitutes || withinCard && !!group?.cardSubstitutes;
  const quantities = members.map(({ item }) => useKg && weights[item.id] ? item.available === null || item.mixed ? null : weights[item.id].availableKg
    : item.available === null || item.mixed || useKg && kilograms(item.unit) === null ? null : item.available * (useKg ? kilograms(item.unit)! : 1));
  const rates = members.map(({ item }) => useKg && weights[item.id] ? weights[item.id].dailyKg
    : item.dailyUse === null || item.mixed || useKg && kilograms(item.unit) === null ? null : item.dailyUse * (useKg ? kilograms(item.unit)! : 1));
  const available = compatible && quantities.every((quantity) => quantity !== null)
    ? quantities.reduce((sum, quantity) => sum + quantity, 0) : null;
  const rate = (pooled || allowOverview) && rates.every((value) => value !== null)
    ? rates.reduce((sum, value) => sum + value, 0) : null;
  const days = available !== null && rate !== null && rate > 0 ? Math.max(0, available) / rate : null;
  const leads = new Set(members.map(({ item }) => leadOverrides[item.id] ?? group?.restockDays ?? null));
  const lead = leads.size === 1 ? [...leads][0] : null;
  const buffer = group?.bufferDays ?? 0;
  const whole = !useKg && members.every(({ catalog }) =>
    !!catalog?.units.find((countingUnit) => countingUnit.code === "base" || countingUnit.label === catalog.unit)?.whole);
  const round = (value: number) => whole ? Math.ceil(value) : Math.ceil(value * 1000) / 1000;
  const minimum = pooled && days !== null && rate !== null && lead ? round(rate * (lead + buffer)) : null;
  const maximum = pooled && days !== null && rate !== null && lead ? round(rate * (2 * lead + buffer)) : null;
  const expectedBy = lead ? addPlanningDays(today, lead) : today;
  const due = members.flatMap(({ item }) => item.supply
    .filter((supply) => supply.matchesUnit && supply.day >= today && supply.day <= expectedBy)
    .map((supply) => ({ supply, item })));
  const unknownSupply = useKg && due.some(({ item }) => weights[item.id] && weights[item.id].fixedKg === null);
  const incoming = due.reduce((sum, { supply, item }) => sum + supply.quantity * (useKg
    ? (weights[item.id]?.fixedKg ?? kilograms(item.unit) ?? 0) : 1), 0);
  const position = Math.max(0, available ?? 0) + incoming;
  const suggested = !unknownSupply && minimum !== null && maximum !== null && position < minimum ? round(maximum - position) : 0;
  return { countFallback, unit, compatible, pooled, available, rate, days, minimum, maximum, suggested, unknownSupply, useKg, mixedLead: leads.size > 1 };
}

// Share one product-level projection across the launcher, Overview and planning filter.
export function planningCoverage(catalog: PickerProduct[], groups: PlanningGroup[],
  weights: PlanningWeights, lead: Record<string, number>) {
  const byId = new Map(catalog.map((product) => [product.id, product]));
  const byGroup = new Map(groups.map((group) => [group.id, group]));
  return (item: PlanningProduct, today: string) => {
    const product = byId.get(item.id);
    const group = product?.group_id ? byGroup.get(product.group_id) : undefined;
    const target = summarizePlanning([{ item, catalog: product }], group, today, weights, false, lead);
    const leadDays = lead[item.id] ?? group?.restockDays;
    const supplyFactor = !target.useKg ? 1 : weights[item.id] ? weights[item.id].fixedKg : kilograms(item.unit);
    const coverage = projectCoverage(item, today, {
      days: target.days, rate: target.rate, supplyFactor,
      targetDays: leadDays ? leadDays + (group?.bufferDays ?? 0) : 0,
    });
    return { ...coverage, rate: target.rate, unit: target.unit };
  };
}
