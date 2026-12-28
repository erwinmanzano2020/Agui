import Link from "next/link";
import { WorkspacePanel } from "@/components/layout/workspace-frame";
import { movementPeriods } from "./movement-periods";
import { ReprintDispatch } from "../reprint-dispatch";
import type { Database, PhysicalCountHistory, ReturnDecisionHistory, StockReturnHistory } from "@/lib/db.types";
import type { ProcessingData, WorkAction } from "@/lib/operations-processing.types";
import type { HQDispatch } from "../types";
import { describeReceivingDetails } from "../receiving-details";
import { stationPrimary, stationSecondary } from "../station-controls";
import { formatNetKg } from "../quantity-format";
import { InventoryToolbar } from "../inventory-workspace";
import styles from "../inventory-workspace.module.css";

type Delivery = Database["public"]["Functions"]["operations_inventory_deliveries"]["Returns"]["deliveries"][number];
type ImportedMovement = Database["public"]["Functions"]["operations_imported_hq_history"]["Returns"][number];
export type MovementFilters = { kind?: string; branch?: string; q?: string; movement?: string; from?: string; to?: string };
type Kind = "receive" | "send" | "processing" | "count" | "return";
type Entry = {
  key: string; reference: string; kind: Kind; title: string; branch: string; at: string;
  detail?: string; note?: string; businessDate?: string; imported?: boolean; returnHref?: string; items: { name: string; amount: string }[];
};
const kinds = { receive: "Receive", send: "Send", processing: "Processing", count: "Physical Count", return: "Return" };
const actions: Record<WorkAction, string> = {
  progress: "Batch progress saved", ready: "Output marked ready", complete: "Batch finished",
  return: "Materials returned", cancel: "Batch canceled",
};
const time = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });

const businessDay = new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeZone: "Asia/Manila" });
const dateValue = (value: string | undefined) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "";

export function MovementHistory({ slug, root, filters, deliveries, releases, processing, imported, counts = [], returns = [], decisions = [], stockSummary }: {
  slug: string; root: string; filters: MovementFilters; deliveries: Delivery[]; releases: HQDispatch["releases"]; processing: ProcessingData; imported: ImportedMovement[];
  stockSummary: React.ReactNode;
  counts?: PhysicalCountHistory[]; returns?: StockReturnHistory[]; decisions?: ReturnDecisionHistory[];
}) {
  const branches = new Map(processing.branches.map((branch) => [branch.id, branch.name]));
  const entries: Entry[] = [
    ...decisions.map((entry): Entry => ({
      key: `return-check/${entry.id}`, reference: entry.id, kind: "return",
      title: `Return checked · ${entry.destination}`, branch: entry.branch, at: entry.at,
      detail: `Checked by ${entry.checker} · Return ${entry.receipt.slice(0, 8).toUpperCase()} · Original release ${entry.release.slice(0, 8).toUpperCase()}`,
      note: entry.reason, items: [
        ...(entry.restocked ? [{ name: entry.name, amount: `+${entry.restocked} ${entry.unit} restocked` }] : []),
        ...(entry.writtenOff ? [{ name: entry.name, amount: `${entry.writtenOff} ${entry.unit} written off` }] : []),
      ],
    })),
    ...returns.map((entry): Entry => ({
      key: `return/${entry.id}`, reference: entry.id, kind: "return",
      title: `Returned from ${entry.destination}`, branch: entry.branch, at: entry.at,
      detail: `Received by ${entry.receiver} · Original release ${entry.release.slice(0, 8).toUpperCase()}`,
      note: entry.reason, items: entry.items.flatMap((item) => [
        ...(item.restocked ? [{ name: item.name, amount: `+${item.restocked} ${item.unit} restocked${item.restockedWeightG == null ? "" : ` · ${formatNetKg(item.restockedWeightG)} net`}` }] : []),
        ...(item.held ? [{ name: item.name, amount: `${item.held} ${item.unit} kept out of available stock${item.heldWeightG == null ? "" : ` · ${formatNetKg(item.heldWeightG)} net`}` }] : []),
      ]),
    })),
    ...counts.map((count): Entry => ({
      key: `count/${count.id}`, reference: count.id, kind: "count", title: "Physical count approved",
      branch: count.branch, at: count.at, detail: `Approved by ${count.reviewedBy}`, note: count.reason,
      items: count.items.map((line) => {
        const difference = Math.round((line.counted - line.expected) * 1_000) / 1_000;
        const weight = line.countedWeightG == null
          ? line.tracksWeight && difference !== 0 ? "Weight incomplete after count" : null
          : `${formatNetKg(line.countedWeightG)} net measured`;
        return { name: line.name, amount: [`${difference > 0 ? "+" : ""}${difference} ${line.unit}`, weight].filter(Boolean).join(" · ") };
      }),
    })),
    ...imported.map((entry): Entry => ({
      ...entry, key: `vvs/${entry.key}`, detail: entry.detail ?? undefined, imported: true,
      businessDate: entry.key.startsWith("agui-") ? undefined : entry.businessDate,
    })),
    ...deliveries.map((entry): Entry => ({
      key: `receive/${entry.legacy}/${entry.id}`, reference: entry.id, kind: "receive",
      title: entry.legacy ? "Stock received" : "Delivery received", branch: entry.branch_name, at: entry.received_at,
      detail: entry.receiving_details ? describeReceivingDetails(entry.receiving_details) : undefined,
      note: entry.receiving_details?.notes ?? undefined,
      items: entry.lines.map((item) => ({ name: [item.product_name, item.caption].filter(Boolean).join(" · "),
        amount: `+${item.entered_display || `${item.quantity} ${item.unit}`}` })),
    })),
    ...releases.map((entry): Entry => ({
      key: `send/${entry.id}`, reference: entry.id, kind: "send",
      title: `Released to ${entry.destination}`, branch: entry.branch, at: entry.released_at,
      returnHref: `${root}/inventory/returns/${entry.id}`,
      detail: [entry.dispatcher && `Released by ${entry.dispatcher}`, entry.handoff && `${entry.handoff.mode === "delivery" ? "Delivery" : "Pickup"} · ${entry.handoff.to}`].filter(Boolean).join(" · "),
      items: entry.lines.map((item) => ({ name: item.name, amount: `−${item.display}` })),
    })),
    ...processing.history.map((entry): Entry => ({
      key: `legacy-processing/${entry.id}`, reference: entry.id, kind: "processing",
      title: `Batch finished · ${entry.name}`, branch: entry.branch, at: entry.posted_at, detail: entry.processors.join(", "),
      items: entry.lines.map((item) => ({ name: item.product_name, amount: `${item.quantity < 0 ? "−" : "+"}${item.entered_display}` })),
    })),
    ...processing.work.flatMap((work) => work.events.map((event): Entry => ({
      key: `processing/${work.id}/${event.sequence}`, reference: work.id, kind: "processing",
      title: `${actions[event.action]} · ${work.name}`, branch: branches.get(work.branch_id) ?? "Branch",
      at: event.recorded_at, detail: [event.stage, ...event.processors].filter(Boolean).join(" · "), note: event.note,
      items: event.lines.map((item) => ({ name: item.name, amount: `${item.kind === "hold" ? "−" : "+"}${item.display}` })),
    }))),
  ];
  const selectedKind = typeof filters.kind === "string" && Object.prototype.hasOwnProperty.call(kinds, filters.kind) ? filters.kind : "";
  const selectedBranch = typeof filters.branch === "string" ? filters.branch : "";
  const query = typeof filters.q === "string" ? filters.q.trim().slice(0, 120) : "";
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const from = dateValue(filters.from);
  const to = dateValue(filters.to);
  const matches = entries.filter((entry) => {
    const date = entry.businessDate ?? businessDay.format(new Date(entry.at));
    if ((from && date < from) || (to && date > to)) return false;
    if ((selectedKind && entry.kind !== selectedKind) || (selectedBranch && entry.branch !== selectedBranch)) return false;
    const searchText = [entry.reference, entry.title, entry.branch, entry.detail, entry.note,
      ...entry.items.flatMap((line) => [line.name, line.amount])].join(" ").toLowerCase();
    return words.every((word) => searchText.includes(word));
  }).sort((a, b) => (b.businessDate ?? businessDay.format(new Date(b.at))).localeCompare(a.businessDate ?? businessDay.format(new Date(a.at))) || b.at.localeCompare(a.at));

  const state = new URLSearchParams();
  for (const [key, value] of Object.entries({ kind: selectedKind, branch: selectedBranch, q: query, from, to })) {
    if (value) state.set(key, value);
  }
  const listHref = `${root}/inventory${state.size ? "?" + state : ""}`;
  const selected = typeof filters.movement === "string"
    ? matches.find((entry) => entry.key === filters.movement || entry.reference === filters.movement) : undefined;

  function filteredHref(changes: Record<string, string>) {
    const next = new URLSearchParams(state);
    for (const [field, value] of Object.entries(changes)) {
      if (value) next.set(field, value); else next.delete(field);
    }
    return `${root}/inventory?${next}`;
  }
  const { today, windows } = movementPeriods(new Date(), {});
  const panel = <WorkspacePanel>
    <section><h2>Transaction type</h2>
      <Link href={filteredHref({kind:""})} aria-current={!selectedKind ? "page" : undefined}>All transactions</Link>
      {Object.entries(kinds).map(([kind, label]) => <Link key={kind} href={filteredHref({kind})}
        aria-current={selectedKind === kind ? "page" : undefined}>{label}</Link>)}
    </section>
    <section><h2>Period</h2>
      <Link href={filteredHref({from:"",to:""})} aria-current={!from && !to ? "page" : undefined}>All dates</Link>
      {windows.filter(w => w.id !== "weekday").map(w => {
        const start = w.start.slice(0,10);
        const end = w.id === "today" ? today : businessDay.format(new Date(Date.parse(w.end) - 1));
        return <Link key={w.id} href={filteredHref({from:start,to:end})}
          aria-current={from === start && to === end ? "page" : undefined}>{w.label}</Link>;
      })}
    </section>
  </WorkspacePanel>;
  if (selected) return <>
    {panel}
    <InventoryToolbar title="Transaction details">
      <div className="flex flex-wrap gap-2">
        <Link href={listHref} className={stationSecondary}>← Back to transactions</Link>
        {selected.returnHref && <ReprintDispatch slug={slug} releaseId={selected.reference} />}
      </div>
    </InventoryToolbar>
    <section id="movement-history" aria-label="Movement history" className={styles.content}>
      <article className={styles.panel}>
        <div className="space-y-2 p-4">
          <h2 className="text-lg font-semibold">{selected.title}</h2>
          <p>{selected.branch} · <time dateTime={selected.businessDate ?? selected.at}>{selected.businessDate ?? time.format(new Date(selected.at))}</time>
            {" · "}<span className="font-mono">{selected.imported ? selected.reference : selected.reference.slice(0, 8).toUpperCase()}</span></p>
          {selected.detail && <p>{selected.detail}</p>}
          {selected.note && <p className="whitespace-pre-wrap">{selected.note}</p>}
          {selected.imported && <p className="text-sm text-muted-foreground">Imported movement</p>}
          {selected.returnHref && <Link href={selected.returnHref} className={stationSecondary}>Return to HQ</Link>}
        </div>
        <table className={styles.table}>
          <thead><tr><th scope="col">Product</th><th scope="col">Quantity</th></tr></thead>
          <tbody>{selected.items.map((item, index) => <tr key={index}><td>{item.name}</td><td>{item.amount}</td></tr>)}</tbody>
        </table>
      </article>
    </section>
  </>;

  return <>
    {panel}
    <InventoryToolbar title="Transactions">
      <form key={state.toString()} action={`${root}/inventory`} className={styles.logSearch}>
        {selectedBranch && <input type="hidden" name="branch" value={selectedBranch} />}
        {selectedKind && <input type="hidden" name="kind" value={selectedKind}/>}
        <input aria-label="Search transactions" name="q" type="search" maxLength={120} defaultValue={query} placeholder="Product, reference or destination" />
        <label>From <input type="date" name="from" defaultValue={from} /></label>
        <label>To <input type="date" name="to" defaultValue={to} /></label>
        <button className={stationPrimary}>Search</button>
        {(query || selectedKind || from || to) && <Link className={stationSecondary} href={filteredHref({kind:"",q:"",from:"",to:""})}>Clear filters</Link>}
      </form>
    </InventoryToolbar>
    <section id="movement-history" aria-label="Movement history" className={styles.content + " space-y-3"}>
      {stockSummary}
      {filters.movement && <p role="status">Transaction unavailable in this selection.</p>}
      {from && to && from > to && <p role="alert">Choose an end date on or after the start date.</p>}
      {matches.length ? <div className={styles.panel}>
        <table className={styles.table}>
          <thead><tr><th scope="col">Transaction</th><th scope="col">Branch</th><th scope="col">Date</th><th scope="col">Reference</th></tr></thead>
          <tbody>{matches.map((entry) => {
            const query = new URLSearchParams(state);
            query.set("movement", entry.key);
            return <tr key={entry.key}>
              <td><Link className={styles.logLink} prefetch={false} href={`${root}/inventory?${query}`}>
                <span>{entry.title}</span><span className={styles.logType}>{kinds[entry.kind]}</span>
              </Link></td>
              <td>{entry.branch}</td>
              <td><time dateTime={entry.businessDate ?? entry.at}>{entry.businessDate ?? time.format(new Date(entry.at))}</time></td>
              <td className="font-mono">{entry.imported ? entry.reference : entry.reference.slice(0, 8).toUpperCase()}</td>
            </tr>;
          })}</tbody>
        </table>
      </div> : <p role="status">{entries.length ? "No matching transactions." : "No stock movements yet."}</p>}
    </section>
  </>;
}
