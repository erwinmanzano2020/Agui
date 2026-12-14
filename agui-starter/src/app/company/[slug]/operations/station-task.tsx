import Link from "next/link";

type Task = "receive" | "send" | "processing" | "return" | "checking" | "stock";
const tasks = {
  receive: { icon: "M4 12h4m8 0h4v8H4v-8m8-8v11m-3-3 3 3 3-3", name: "Receive Stock", detail: "Add stock that arrived" },
  send: { icon: "M4 12h4m8 0h4v8H4v-8m8 3V4m-3 3 3-3 3 3", name: "Send Stock", detail: "Send stock to a branch or store" },
  processing: { icon: "M2 7h6v6H2zM16 11h6v6h-6zM5 13v1a1 1 0 0 0 1 1h7m-2-2 2 2-2 2", name: "Processing", detail: "Record what you used and made" },
  return: { icon: "M9 7H4v-5M4 7h9a6 6 0 0 1 0 12H7", name: "Return Stock", detail: "Record stock that came back" },
  checking: { icon: "M9 3h6v4H9zM8 5H5v16h14V5h-3m-7 8 2 2 4-4", name: "For Checking", detail: "Review goods set aside" },
  stock: { icon: "M3 5h18v14H3zM3 10h18m-12 0v9m4-5h4", name: "View Stock", detail: "Check what is ready to send" },
} satisfies Record<Task, { icon: string; name: string; detail: string }>;

export function StationTask({ task, href, onClick, caption }: { task: Task; href?: string; onClick?: () => void; caption?: string }) {
  const { icon, name, detail } = tasks[task];
  const content = <>
    <span className="hq-task-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" focusable="false">
        <path d={icon} />
      </svg>
    </span>
    <span className="text-xl font-semibold">{name}</span>
    <span className="text-sm text-muted-foreground">{caption ?? detail}</span>
  </>;
  return href ? <Link href={href} className="hq-task">{content}</Link> :
    <button type="button" onClick={onClick} className="hq-task">{content}</button>;
}
