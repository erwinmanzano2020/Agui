import Link from "next/link";
import { stationControl, stationSecondary } from "../../station-controls";
import { InventoryToolbar, inventoryWorkspaceData } from "../../inventory-workspace";
import { loadAttentionRules } from "../../stock-planning/attention.server";
import { countOpenBatches, summarizeStockAttention } from "../../stock-planning/forecast";
import styles from "../../inventory-workspace.module.css";

export const dynamic = "force-dynamic";

type TaskIcon = "receive" | "send" | "return" | "processing" | "count" | "planning";
const taskIcons: Record<TaskIcon, string> = {
  receive: "M12 3v10m0 0 4-4m-4 4-4-4M4 13v7h16v-7",
  send: "M12 14V4m0 0 4 4m-4-4-4 4M4 13v7h16v-7",
  return: "M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3",
  processing: "M4 5h6v6H4zm10 8h6v6h-6zM10 8h4m-2 0v5M7 11v4h7",
  count: "M8 4H5v17h14V4h-3M8 3h8v5H8zm0 11 3 3 5-6",
  planning: "M4 20V5m0 15h17M7 16l4-4 3 2 6-7M16 7h4v4",
};

function TaskCard({ title, icon, href, action, metric, children }: {
  title: string;
  icon: TaskIcon;
  href: string;
  action: string;
  metric?: { count: number; label: string };
  children: React.ReactNode;
}) {
  return <Link className={styles.overviewTask} href={href}>
    <span className={styles.overviewTaskHeading}>
      <span className={styles.overviewTaskIcon} aria-hidden>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d={taskIcons[icon]} />
        </svg>
      </span>
      {title}
    </span>
    {metric && <span className={styles.overviewTaskMetric} data-pending={metric.count > 0}>
      <strong>{metric.count}</strong> {metric.label}
    </span>}
    <span className={styles.overviewTaskDescription}>{children}</span>
    <span className={styles.overviewTaskAction}>{action}<span aria-hidden> →</span></span>
  </Link>;
}

export default async function InventoryOverview({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ branch?: string }>;
}) {
  const [{ slug }, { branch }] = await Promise.all([params, searchParams]);
  const { house, supabase, scope } = await inventoryWorkspaceData(slug);
  const root = `/company/${slug}/operations`;
  const selected = scope.branches.find((entry) => entry.id === branch)
    ?? scope.branches.find((entry) => entry.name.toLowerCase() === "hq") ?? scope.branches[0];

  if (!selected) return <>
    <InventoryToolbar title="Overview" />
    <p className={styles.content}>You need an assigned branch to view inventory.</p>
  </>;

  const [counts, planning, calculate] = scope.canManage ? await Promise.all([
    supabase.rpc("operations_physical_count_workspace", { p_house: house.id, p_branch: selected.id }),
    supabase.rpc("operations_stock_planning", { p_house: house.id, p_branch: selected.id }),
    loadAttentionRules(supabase, house.id).then((load) => load?.(selected.id)),
  ]) : [null, null, null];

  const pending = counts?.data?.pending?.length;
  const data = planning?.data;
  const batches = data?.batches ? countOpenBatches(data.batches) : undefined;
  const attention = data?.products && calculate ? summarizeStockAttention(data.products, data.today, calculate) : undefined;
  const branchName = encodeURIComponent(selected.name);

  return <>
    <InventoryToolbar title="Overview">
      <form action={`${root}/inventory/overview`} className={styles.overviewBranchForm}>
        <label htmlFor="overview-branch" className="text-sm font-medium">Branch</label>
        <select key={selected.id} id="overview-branch" name="branch" defaultValue={selected.id} className={stationControl}>
          {scope.branches.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
        </select>
        <button className={stationSecondary}>Apply</button>
      </form>
    </InventoryToolbar>
    <main className={styles.content}>
      <section className={styles.overviewSection} aria-labelledby="daily-tasks">
        <div className={styles.overviewLead}>
          <h2 id="daily-tasks">Daily operations</h2>
          {scope.canManage && <Link className={styles.overviewHistoryLink} href={`${root}/inventory?branch=${branchName}#movement-history`}>
            Movement history <span aria-hidden>→</span>
          </Link>}
        </div>
        <div className={styles.overviewTasks}>
          <TaskCard title="Receive Stock" icon="receive" href={`${root}/staff-station`} action="Record delivery">
            Enter quantities and box weights for incoming stock.
          </TaskCard>
          {scope.canManage ? <>
            <TaskCard title="Send Stock" icon="send" href={`${root}/hq-station/send`} action="Prepare dispatch">
              Pick items to send to another branch.
            </TaskCard>
            <TaskCard title="Return Stock" icon="return" href={`${root}/inventory?kind=send&branch=${branchName}#movement-history`} action="Find dispatch">
              Record a full or partial return against a past dispatch.
            </TaskCard>
          </> : <TaskCard title="Physical Count" icon="count" href={`${root}/physical-count?branch=${selected.id}`} action="Start count">
            Record the stock on hand at {selected.name}.
          </TaskCard>}
        </div>
      </section>
      {scope.canManage && <section className={styles.overviewSection} aria-labelledby="review-tasks">
        <div className={styles.overviewLead}>
          <h2 id="review-tasks">Review &amp; planning <span>· {selected.name}</span></h2>
        </div>
        <div className={styles.overviewTasks}>
          <TaskCard title="Processing" icon="processing"
            href={`${root}/hq-station/processing${batches ? "?view=ongoing" : ""}`}
            metric={batches == null ? undefined : { count: batches, label: batches === 1 ? "open batch" : "open batches" }}
            action={batches == null ? "Open processing" : batches ? "View open batches" : "Start batch"}>
            {batches ? "Continue work and record finished products." : "Track materials used and products made."}
          </TaskCard>
          <TaskCard title="Count Review" icon="count" href={`${root}/physical-count?branch=${selected.id}#pending-review`}
            metric={pending == null ? undefined : { count: pending, label: pending === 1 ? "count awaiting review" : "counts awaiting review" }}
            action={pending ? "Review counts" : "View counts"}>
            Compare physical counts with recorded stock.
          </TaskCard>
          <TaskCard title="Stock & Planning" icon="planning"
            href={`${root}/stock-planning?branch=${selected.id}${attention?.total ? "&filter=attention" : ""}`}
            metric={attention && { count: attention.total, label: attention.total === 1 ? "item to review" : "items to review" }}
            action={attention?.total ? "Review flagged items" : "View stock planning"}>
            {attention?.total ? <span className={styles.overviewReasons} role="list" aria-label="Primary reason per item">
              {Object.entries(attention.reasons).map(([reason, count]) => count > 0 &&
                <span key={reason} role="listitem"><b>{count}</b> {reason}</span>)}
            </span> : "Check stock coverage and suggested actions."}
          </TaskCard>
        </div>
      </section>}
    </main>
  </>;
}
