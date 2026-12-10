import Link from "next/link";

type Task = "receive" | "send" | "processing";
const tasks = {
  receive: { icon: "M4 12h4m8 0h4v8H4v-8m8-8v11m-3-3 3 3 3-3", name: "Receive Stock", detail: "Add stock that arrived" },
  send: { icon: "M4 12h4m8 0h4v8H4v-8m8 3V4m-3 3 3-3 3 3", name: "Send Stock", detail: "Send stock to a branch or store" },
  processing: { icon: "M2 7h6v6H2zM16 11h6v6h-6zM5 13v1a1 1 0 0 0 1 1h7m-2-2 2 2-2 2", name: "Processing", detail: "Record what you used and made" },
} satisfies Record<Task, { icon: string; name: string; detail: string }>;

export function StationTask({ task, href, onClick }: { task: Task; href?: string; onClick?: () => void }) {
  const { icon, name, detail } = tasks[task];
  const content = <>
    <span className="hq-task-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" focusable="false">
        <path d={icon} />
      </svg>
    </span>
    <span className="text-xl font-semibold">{name}</span>
    <span className="text-sm text-muted-foreground">{detail}</span>
  </>;
  return href ? <Link href={href} className="hq-task">{content}</Link> :
    <button type="button" onClick={onClick} className="hq-task">{content}</button>;
}
