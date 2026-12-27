"use client";

import { useState } from "react";
import type { PlanningGroup, PlanningProduct, PlanningWeights } from "@/lib/db.types";
import type { PickerLayout } from "@/lib/operations-picker-layout.types";
import type { PickerProduct } from "../types";
import { formatUnitLabel } from "../quantity-format";
import { catalogHierarchy, type InventoryNode } from "../catalog-hierarchy";
import { InventoryTreeRows, type InventoryTableRow } from "../inventory-tree-rows";
import { stationControl } from "../station-controls";
import styles from "../inventory-workspace.module.css";
import { DualLabel } from "../dual-label";
import { planningLines } from "../dual-units";
import { GroupSettings } from "./planning-groups";
import { summarizePlanning, type Member } from "./planning-summary";

const number = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 3 });
const days = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 1 });
const amount = (value: number, unit: string) => `${number.format(value)} ${formatUnitLabel(unit, value)}`;

export function PlanningSummary({ slug, today, products, catalog, groups, visibleIds, initialGroup, openProduct, layout, weights, lead, source }: {
  slug: string; today: string; products: PlanningProduct[]; catalog: PickerProduct[]; groups: PlanningGroup[];
  visibleIds: Set<string>; initialGroup?: string; openProduct: (id: string) => void; layout?: PickerLayout; weights: PlanningWeights;
  lead: Record<string, number>; source: "dispatch" | "recorded";
}) {
  const [category, setCategory] = useState("");
  const catalogById = new Map(catalog.map((item) => [item.id, item]));
  const groupById = new Map(groups.map((group) => [group.id, group]));
  const categories = [...new Set(catalog.map(({ category }) => category).filter(Boolean))].sort();
  const members = products.map((item) => ({ item, catalog: catalogById.get(item.id) }));
  const tree = catalogHierarchy(members, ({ item, catalog }) => catalog ?? { id: item.id, name: item.name, section: item.name }, layout)
    .filter(({ key, members }) => (!category || members.some(({ catalog }) => catalog?.category === category))
      && (key === initialGroup || members.some(({ item }) => visibleIds.has(item.id))));

  function row(node: InventoryNode<Member>, group?: PlanningGroup, isGroup = false): InventoryTableRow {
    const children = node.children.map((child) => row(child, group));
    const summary = summarizePlanning(node.members, group, today, weights, true, lead, !isGroup);
    const { unit, available, days: coverage, rate, maximum, minimum, suggested } = summary;
    const labels = planningLines(node.members, weights, summary);
    const shortest = children.length ? node.children.map((child) => ({
      label: child.label, days: summarizePlanning(child.members, group, today, weights, true, lead, true).days,
    })).filter(({ days }) => days !== null).sort((a, b) => a.days! - b.days!)[0] : undefined;
    const earlier = shortest && coverage !== null && shortest.days! < coverage;
    const needsDispatchSource = summary.useKg && source === "recorded" && node.members.some(({ item }) => !!weights[item.id]);
    const status = summary.unknownSupply ? "Review incoming weight" : earlier ? `Review ${shortest.label}`
      : suggested > 0 ? <>Restock <DualLabel lines={labels.target(suggested)} /></> : minimum !== null ? "Stock target covered"
        : available === 0 ? "Out of stock" : summary.mixedLead ? "Different lead times"
          : !summary.pooled && children.length ? "Review individual rows"
          : coverage !== null && !group?.restockDays ? "Set lead time" : "Review stock or usage";
    return { key: node.key, label: node.label, children, subtitle: isGroup ? group?.category : undefined,
      itemAction: !children.length ? <button type="button" className="min-h-10 px-1 text-left underline underline-offset-4"
        onClick={() => openProduct(node.members[0].item.id)}>{node.label}</button> : undefined,
      cells: <>
        <td><DualLabel lines={labels.stock} /></td>
        <td>{coverage !== null ? <>{days.format(coverage)} days<small className="block text-muted-foreground">By {formatUnitLabel(unit, 1)}{summary.countFallback && " · kg pending"}</small></>
          : available === null ? "Unavailable" : needsDispatchSource ? "Set dispatch source" : rate === 0 ? "No recent usage" : "Need more history"}</td>
        <td>{rate === null ? "—" : amount(rate, unit)}</td>
        <td>{minimum === null ? "—" : <DualLabel lines={labels.target(minimum)} />}</td>
        <td>{maximum === null ? "—" : <DualLabel lines={labels.target(maximum)} />}</td>
        <td>{status}</td>
      </>,
    };
  }
  const selected = initialGroup ? groupById.get(initialGroup) : undefined;
  return <section aria-label="Stock planning summary" className="space-y-3">
    <div className="max-w-64 text-sm font-medium">
      <label htmlFor="planning-category">Category</label>
      <select id="planning-category" className={stationControl} value={category} onChange={(event) => setCategory(event.target.value)}>
        <option value="">All categories</option>
        {categories.map((label) => <option key={label}>{label}</option>)}
      </select>
    </div>
    <p className="text-sm">≈ Estimated boxes use the current average net weight, rounded up. Recorded kg exclude unweighed boxes.</p>
    <div className={styles.summaryTable + " " + styles.panel}>
      <table className={styles.table}>
        <thead><tr>{["Product group", "Available", "Days Left", "Avg. used / day", "Suggested Min", "Suggested Max", "Suggested Action"]
          .map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
        <InventoryTreeRows rows={tree.map((node) => row(node, groupById.get(node.key), true))}
          initiallyOpen={initialGroup ? [initialGroup] : undefined} />
      </table>
      {!tree.length && <p role="status" className="p-4">No matching stock.</p>}
    </div>
    {selected && <GroupSettings slug={slug} group={selected} />}
  </section>;
}
