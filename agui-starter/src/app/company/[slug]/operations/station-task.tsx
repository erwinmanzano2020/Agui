import Link from "next/link";
import styles from "./station-frame.module.css";

type Task = "receive" | "send" | "processing" | "return" | "checking" | "stock";
const tasks = {
  receive: { icon: "M8 11H5l-2 3v7h18v-7l-2-3h-3M3 14h18m-12 4h6m-3-16v9m-3-3 3 3 3-3", name: "Receive Stock", detail: "Add stock that arrived" },
  send: { icon: "M8 11H5l-2 3v7h18v-7l-2-3h-3M3 14h18m-12 4h6m-3-7V2M9 5l3-3 3 3", name: "Send Stock", detail: "Send stock to a branch or store" },
  processing: { icon: "M2 4h8v8H2zm0 3h8m4 5h8v8h-8zm0 3h8M5 14v2a2 2 0 0 0 2 2h4m-2-2 2 2-2 2", name: "Processing", detail: "Record what you used and made" },
  return: { icon: "M2 10h10v10H2zm0 3h10m2-7h4a4 4 0 0 1 0 8h-3m2-11-3 3 3 3", name: "Return Stock", detail: "Record stock that came back" },
  checking: { icon: "M9 3h6v4H9zM8 5H5v16h14V5h-3m-7 8 2 2 4-4", name: "For Checking", detail: "Review goods set aside" },
  stock: { icon: "M3 3v18M21 3v18M3 11h18M3 20h18M5 5h6v6H5zm8-2h6v8h-6zM5 15h6v5H5zm8-2h6v7h-6z", name: "View Stock", detail: "Check available stock" },
} satisfies Record<Task, { icon: string; name: string; detail: string }>;

const launcherIcons: Partial<Record<Task, string>> = {
  receive: "M9 3v7m-3-3 3 3 3-3M3 17h18m-16 0v4m14-4v4m-6-9h6v5h-6zm-8 0h6v5H5z",
  send: "M3 20V8l7-4 7 4v3m0 7v2H3m4 0v-8h4v8m2-5h9m-3-3 3 3-3 3",
};

export function StationTask({ task, href, onClick, launcher = false, pendingCount }: {
  task: Task; href?: string; onClick?: () => void; launcher?: boolean; pendingCount?: number;
}) {
  const { icon, name, detail } = tasks[task];
  const className = "hq-task" + (launcher ? " " + styles.launcherTask : "");
  const content = <>
    <span className={styles.taskIconRow}>
      <span className="hq-task-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" focusable="false">
          <path d={(launcher && launcherIcons[task]) || icon} />
        </svg>
      </span>
      {pendingCount !== undefined && pendingCount > 0 && <span className={styles.taskPending}>{pendingCount}<span className={launcher ? "sr-only" : undefined}> pending</span></span>}
    </span>
    <span className={styles.taskName + " text-xl font-semibold"}>{name}</span>
    {!launcher && <span className="text-sm text-muted-foreground">{detail}</span>}
  </>;
  return href ? <Link href={href} className={className}>{content}</Link> :
    <button type="button" onClick={onClick} className={className}>{content}</button>;
}
