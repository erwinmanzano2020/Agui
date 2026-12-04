import Link from "next/link";

type Task = "receive" | "send" | "processing";
const tasks = {
  receive: { icon: "↓", name: "Receive Stock", detail: "Record a delivery or purchase" },
  send: { icon: "↑", name: "Send Stock", detail: "Release stock to a destination" },
  processing: { icon: "↻", name: "Processing", detail: "Record what you used and made" },
} satisfies Record<Task, { icon: string; name: string; detail: string }>;

export function StationTask({ task, href, onClick }: { task: Task; href?: string; onClick?: () => void }) {
  const { icon, name, detail } = tasks[task];
  const content = <>
    <span className="hq-task-icon text-2xl" aria-hidden="true">{icon}</span>
    <span className="text-xl font-semibold">{name}</span>
    <span className="text-sm text-muted-foreground">{detail}</span>
  </>;
  return href ? <Link href={href} className="hq-task">{content}</Link> :
    <button type="button" onClick={onClick} className="hq-task">{content}</button>;
}
