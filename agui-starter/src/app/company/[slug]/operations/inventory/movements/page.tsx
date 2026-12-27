import Link from "next/link";
import { notFound } from "next/navigation";
import type { OperationsMovementLine } from "@/lib/db.types";
import { matchesInventory } from "../../inventory-summary";
import { catalogHierarchy, type InventoryNode } from "../../catalog-hierarchy";
import { InventoryTreeRows, type InventoryTableRow } from "../../inventory-tree-rows";
import { InventoryToolbar, inventoryWorkspaceData } from "../../inventory-workspace";
import styles from "../../inventory-workspace.module.css";
import { movementLines } from "../../dual-units";
import { DualLabel } from "../../dual-label";
import { ReprintDispatch } from "../../reprint-dispatch";
import { stationControl, stationPrimary, stationSecondary } from "../../station-controls";
import { movementPeriods } from "../movement-periods";
import { recordsInPeriod } from "../movement-summary";

export const dynamic = "force-dynamic";

const kinds = {
  send: "Sent out", receive: "Received", return: "Returned from dispatch",
  processing: "Set aside or used in processing", output: "Processing output", count: "Count adjustments",
};
const timestamp = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });
const scalar = (value: unknown) => typeof value === "string" ? value : "";
export default async function MovementSummaryPage({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ slug }, raw] = await Promise.all([params, searchParams]);
  const { house, supabase, scope } = await inventoryWorkspaceData(slug);
  if (!scope.canManage) notFound();
  const root = `/company/${slug}/operations/inventory`;
  const href = root + "/movements";
  const branch = scope.branches.find((entry) => entry.id === scalar(raw.branch))
    ?? (!raw.branch && (scope.branches.find((entry) => entry.name.toLowerCase() === "hq") ?? scope.branches[0]));
  if (raw.branch && !branch) notFound();
  const kind = (Object.prototype.hasOwnProperty.call(kinds, scalar(raw.kind)) ? raw.kind : "send") as keyof typeof kinds;
  const q = scalar(raw.q).trim().slice(0, 120);
  const category = scalar(raw.category).slice(0, 120);
  const dates = { from: scalar(raw.from), to: scalar(raw.to), compareFrom: scalar(raw.compareFrom), compareTo: scalar(raw.compareTo) };
  const { windows, error, today } = movementPeriods(new Date(), dates);
  const [result, picker, layout, groups] = await Promise.all([branch ? supabase.rpc("operations_movement_report", {
    p_house: house.id, p_branch: branch.id, p_kind: kind,
    p_windows: windows.filter(({ start, end }) => Date.parse(start) < Date.parse(end))
      .map(({ start, end }) => ({ start_at: start, end_at: end })),
  }) : null,
    supabase.rpc("operations_get_picker", { p_house: house.id }),
    supabase.rpc("operations_get_picker_layout", { p_house: house.id }),
    supabase.rpc("operations_get_catalog_groups", { p_house: house.id }),
  ]);
  if (result?.error?.code === "42501") notFound();
  if (result?.error) throw new Error("Could not load the movement report.");
  if (picker.error || groups.error) throw new Error("Could not load catalog grouping for Movements.");
  const records = result?.data ?? [];
  const categories = [...new Set(records.map(({ item }) => item.category).filter((value): value is string => !!value))].sort();
  const catalog = new Map(picker.data?.products.map((item) => [item.id, item]));
  const byGroup = new Map(groups.data?.map((group) => [group.id, group.card_by]));
  const product = ({ item }: OperationsMovementLine) => catalog.get(item.id) ?? {
    id: item.id, name: item.name, section: item.group ?? item.name, group_id: item.groupId,
    brand: item.brand, form: item.form, pack_size: item.packSize, pack_unit: item.packUnit, pack_format: item.packFormat,
    card_by: item.groupId ? byGroup.get(item.groupId) : undefined,
  };
  const rows = catalogHierarchy(records, product, layout.data ?? undefined)
    .filter((row) => row.members.some(({ item }) => matchesInventory(item, q, category)));
  const period = windows.find((entry) => entry.id === scalar(raw.period));
  let selected: InventoryNode<OperationsMovementLine> | undefined;
  let initiallyOpen: string[] = [];
  function locate(nodes: InventoryNode<OperationsMovementLine>[], parents: string[] = []) {
    for (const node of nodes) {
      if (node.key === scalar(raw.row)) {
        selected = node;
        initiallyOpen = parents;
        return;
      }
      locate(node.children, [...parents, node.key]);
      if (selected) return;
    }
  }
  locate(rows);
  const snapshot = selected && period ? recordsInPeriod(selected.members, period) : [];
  const comparison = windows.find((entry) => entry.id === "comparison");
  const current = windows.find((entry) => entry.id === "selected");
  const state = new URLSearchParams();
  for (const [key, value] of Object.entries({ branch: branch ? branch.id : "", kind, q, category, ...dates })) {
    if (value) state.set(key, value);
  }
  const drillHref = (row: string, periodId: string) => {
    const query = new URLSearchParams(state);
    query.set("row", row);
    query.set("period", periodId);
    return `${href}?${query}#movement-records`;
  };

  return <>
    <InventoryToolbar title="Movements">
      <Link href={root + "#movement-history"} className={stationSecondary}>Movement History</Link>
    </InventoryToolbar>
    <div className={styles.content + " space-y-4"}>
      {branch ? <>
        <form method="get" action={href} className="space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-sm font-medium">Branch
              <select className={stationControl} name="branch" defaultValue={branch.id}>
                {scope.branches.map((entry) => <option value={entry.id} key={entry.id}>{entry.name}</option>)}
              </select>
            </label>
            <label className="text-sm font-medium">Movement
              <select className={stationControl} name="kind" defaultValue={kind}>
                {Object.entries(kinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
            <label className="text-sm font-medium">Category
              <select className={stationControl} name="category" defaultValue={category}>
                <option value="">All categories</option>
                {category && !categories.includes(category) && <option>{category}</option>}
                {categories.map((entry) => <option key={entry}>{entry}</option>)}
              </select>
            </label>
            <label className="min-w-48 flex-1 text-sm font-medium">Find a product
              <input className={stationControl} name="q" type="search" defaultValue={q} placeholder="Group, variant, or brand" maxLength={120}/>
            </label>
            <button className={stationPrimary}>Apply filters</button>
          </div>
          <details className={styles.panel + " p-3"} open={Object.values(dates).some(Boolean) || undefined}>
            <summary className="cursor-pointer font-semibold">Compare custom dates</summary>
            <div className="mt-3 flex flex-wrap items-end gap-3">
              {([
                ["from","Selected from"],["to","Selected through"],
                ["compareFrom","Compare from"],["compareTo","Compare through"],
              ] as const).map(([field,label]) => <label key={field} className="text-sm font-medium">{label}
                <input className={stationControl} name={field} type="date" min="2000-01-01" max={today} defaultValue={dates[field]} />
              </label>)}
              <button className={stationPrimary}>Compare</button>
              {Object.values(dates).some(Boolean) && <Link className={stationSecondary}
                href={`${href}?${new URLSearchParams({branch:branch.id,kind,q,category})}`}>Clear comparison</Link>}
            </div>
          </details>
          {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
        </form>
        <p className="text-sm text-muted-foreground">Posted movements · Manila time. Today and the same weekday last week use the same time cutoff.</p>
        <div className={styles.summaryTable + " " + styles.panel}>
          <table aria-label="Movement totals" className={styles.table}>
            <thead><tr>
              <th scope="col">Product group</th>
              {windows.map((entry) => <th scope="col" key={entry.id}>{entry.label}
                <small className="block font-normal text-muted-foreground">{entry.caption}</small>
              </th>)}
              {current && comparison && <th scope="col">Change</th>}
            </tr></thead>
            <InventoryTreeRows key={scalar(raw.row) || "closed"} initiallyOpen={initiallyOpen} rows={rows.map(function toRow(row): InventoryTableRow {
              return { key: row.key, label: row.label, children: row.children.map(toRow), cells: <>
                {windows.map((entry) => {
                  const lines = recordsInPeriod(row.members, entry);
                  const label = movementLines(lines, catalog);
                  return <td key={entry.id}>{lines.length
                    ? <Link href={drillHref(row.key, entry.id)} aria-label={`${row.label}, ${entry.label}: ${label.join(", ")}`}
                      aria-current={scalar(raw.row) === row.key && period?.id === entry.id ? "true" : undefined}><DualLabel lines={label} /></Link>
                    : "0"}</td>;
                })}
                {current && comparison && <td><DualLabel lines={movementLines(recordsInPeriod(row.members, current), catalog, recordsInPeriod(row.members, comparison))} /></td>}
              </> };
            })} />
          </table>
          {!rows.length && <p role="status" className="p-4">No matching posted movements in these periods.</p>}
        </div>
        {selected && period && <section id="movement-records" aria-label="Movement records" className={styles.panel}>
          <div className="flex flex-wrap items-center justify-between gap-2 p-4">
            <div><h2 className="font-semibold">{selected.label} · {period.label}</h2>
              <p className="text-sm text-muted-foreground">{period.caption} · {movementLines(snapshot, catalog).join(" · ")}</p></div>
            <Link href={`${href}?${state}`} className={stationSecondary}>Close records</Link>
          </div>
          {snapshot.length ? <div className={styles.summaryTable}><table className={styles.table}>
            <thead><tr><th scope="col">Record</th><th scope="col">Item</th><th scope="col">Quantity</th><th scope="col">Recorded</th>{kind === "send" && <th scope="col">Receipt</th>}</tr></thead>
            <tbody>{snapshot.map((line, index) => <tr key={line.reference + line.item.id + index}>
              <td><strong>{line.label}</strong><small className="block font-mono">{line.reference.slice(0, 8).toUpperCase()}</small>
                {line.context && kind !== "send" && <small className="block">{line.context}</small>}</td>
              <td>{line.item.name}</td>
              <td><DualLabel lines={movementLines([line], catalog)} /></td>
              <td><time dateTime={line.at}>{timestamp.format(new Date(line.at))}</time></td>
              {kind === "send" && <td><ReprintDispatch slug={slug} releaseId={line.reference} /></td>}
            </tr>)}</tbody>
          </table></div> : <p className="p-4">No posted records for this cell.</p>}
        </section>}
      </> : <p role="status">You need an assigned branch to view movements.</p>}
    </div>
  </>;
}
