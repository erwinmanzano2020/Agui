import Link from "next/link";
import { ReprintDispatch } from "../reprint-dispatch";
import type { Database, PhysicalCountHistory, ReturnDecisionHistory, StockReturnHistory } from "@/lib/db.types";
import type { ProcessingData, WorkAction } from "@/lib/operations-processing.types";
import type { HQDispatch } from "../types";
import { describeReceivingDetails } from "../receiving-details";
import { stationControl, stationPrimary, stationSecondary } from "../station-controls";

type Delivery = Database["public"]["Functions"]["operations_inventory_deliveries"]["Returns"]["deliveries"][number];
type ImportedMovement = Database["public"]["Functions"]["operations_imported_hq_history"]["Returns"][number];
export type MovementFilters = { kind?: string; branch?: string; q?: string };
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

export function MovementHistory({ slug, root, filters, deliveries, releases, processing, imported, counts = [], returns = [], decisions = [] }: {
  slug: string; root: string; filters: MovementFilters; deliveries: Delivery[]; releases: HQDispatch["releases"]; processing: ProcessingData; imported: ImportedMovement[];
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
        ...(item.restocked ? [{ name: item.name, amount: `+${item.restocked} ${item.unit} restocked` }] : []),
        ...(item.held ? [{ name: item.name, amount: `${item.held} ${item.unit} kept out of available stock` }] : []),
      ]),
    })),
    ...counts.map((count): Entry => ({
      key: `count/${count.id}`, reference: count.id, kind: "count", title: "Physical count approved",
      branch: count.branch, at: count.at, detail: `Approved by ${count.reviewedBy}`, note: count.reason,
      items: count.items.map((line) => {
        const difference = Math.round((line.counted - line.expected) * 1_000) / 1_000;
        return { name: line.name, amount: `${difference > 0 ? "+" : ""}${difference} ${line.unit}` };
      }),
    })),
    ...imported.map((entry): Entry => ({
      ...entry, key: `vvs/${entry.key}`, detail: entry.detail ?? undefined, imported: true,
      businessDate: entry.key.startsWith("agui-send/") ? undefined : entry.businessDate,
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
  const branchChoices = [...new Set(entries.map((entry) => entry.branch))].sort((a, b) => a.localeCompare(b));
  const selectedKind = typeof filters.kind === "string" && Object.prototype.hasOwnProperty.call(kinds, filters.kind) ? filters.kind : "";
  const selectedBranch = typeof filters.branch === "string" && branchChoices.includes(filters.branch) ? filters.branch : "";
  const query = typeof filters.q === "string" ? filters.q.trim().slice(0, 120) : "";
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = entries.filter((entry) => {
    if ((selectedKind && entry.kind !== selectedKind) || (selectedBranch && entry.branch !== selectedBranch)) return false;
    const searchText = [entry.reference, entry.title, entry.branch, entry.detail, entry.note,
      ...entry.items.flatMap((line) => [line.name, line.amount])].join(" ").toLowerCase();
    return words.every((word) => searchText.includes(word));
  }).sort((a, b) => (b.businessDate ?? businessDay.format(new Date(b.at))).localeCompare(a.businessDate ?? businessDay.format(new Date(a.at))) || b.at.localeCompare(a.at));

  return <section id="movement-history" aria-labelledby="movement-heading" className="space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-5">
    <h2 id="movement-heading" className="text-xl font-semibold">Movement history</h2>
    <form key={JSON.stringify([query, selectedKind, selectedBranch])}
      action={`${root}/inventory#movement-history`} className="flex flex-wrap items-end gap-3">
      <label className="min-w-40 flex-1 text-sm font-medium">Search movements
        <input className={stationControl} name="q" type="search" maxLength={120} defaultValue={query} placeholder="Product, reference, or destination" />
      </label>
      <label className="min-w-28 text-sm font-medium">Task
        <select name="kind" className={stationControl} defaultValue={selectedKind}>
          <option value="">All tasks</option>
          {Object.entries(kinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      <label className="min-w-28 text-sm font-medium">Branch
        <select name="branch" className={stationControl} defaultValue={selectedBranch}>
          <option value="">All branches</option>
          {branchChoices.map((branch) => <option key={branch}>{branch}</option>)}
        </select>
      </label>
      <button className={stationPrimary}>Search</button>
      {(query || selectedKind || selectedBranch) && <Link className={stationSecondary + " inline-flex items-center"}
        href={`${root}/inventory#movement-history`}>Clear filters</Link>}
    </form>
    {matches.length ? <ul className="divide-y divide-border">
      {matches.map((entry) => <li key={entry.key}>
        <details className="py-3">
          <summary className="min-h-11 cursor-pointer rounded-lg px-1">
            <span className="font-semibold">{entry.title}</span>
            <span className="mt-1 block text-sm text-muted-foreground">
              {kinds[entry.kind]} · {entry.branch} · <time dateTime={entry.businessDate ?? entry.at}>{entry.businessDate ?? time.format(new Date(entry.at))}</time>
              {" · "}<span className="font-mono">{entry.imported ? entry.reference : entry.reference.slice(0, 8).toUpperCase()}</span>
            </span>
          </summary>
          <div className="space-y-2 px-1 py-2">
            {entry.imported && <p className="text-sm text-muted-foreground">
              {entry.key.startsWith("vvs/agui-send/") ? "Copied from live Agui" : "Imported from VVS Staff Station"}
            </p>}
            {entry.detail && <p className="break-words text-sm">{entry.detail}</p>}
            {entry.returnHref && <div className="flex flex-wrap gap-2">
              <ReprintDispatch slug={slug} releaseId={entry.reference} />
              <Link href={entry.returnHref} className={stationSecondary + " inline-flex items-center"}>Return to HQ</Link>
            </div>}
            {entry.note && <p className="whitespace-pre-wrap break-words text-sm">{entry.note}</p>}
            <ul className="space-y-1">{entry.items.map((line, index) =>
              <li key={index} className="flex flex-wrap justify-between gap-2"><span>{line.name}</span><strong>{line.amount}</strong></li>)}</ul>
          </div>
        </details>
      </li>)}
    </ul> : <p role="status">{entries.length ? "No matching movements." : "No stock movements yet."}</p>}
  </section>;
}
