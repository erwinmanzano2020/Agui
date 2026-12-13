import Link from "next/link";
import type { ReactNode } from "react";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { stationSecondary } from "./station-controls";
import styles from "./station-frame.module.css";

export function StationFrame({ home, onHome, title, route, summary, change, children, actions, className = "" }: {
  home: string;
  onHome?: () => void;
  title: string;
  route?: string;
  summary?: ReactNode;
  change?: ReactNode;
  children: ReactNode;
  actions: ReactNode;
  className?: string;
}) {
  const backClass = stationSecondary + " " + styles.backToStation;
  const backLabel = <><span aria-hidden="true">←</span> Inventory Control Center</>;
  return <div className={styles.frame + " " + className}>
    <header className={styles.header}>
      {onHome ? <button type="button" onClick={onHome} className={backClass}>{backLabel}</button> :
        <Link href={home} className={backClass}>{backLabel}</Link>}
      <div className={styles.headerContext}>
        <h1 className={styles.headerTitle}>
          {title}{route && <> <span aria-hidden="true">·</span> <strong>{route}</strong></>}
        </h1>
        {summary && <p>{summary}</p>}
      </div>
      <div className={styles.headerActions}>
        {change}
        <details className={styles.menu}>
          <summary aria-label="Station options" className="grid size-11 cursor-pointer list-none place-items-center rounded-lg border border-border text-lg">⋯</summary>
          <div className="absolute right-0 z-20 mt-1 flex min-w-32 items-center gap-2 rounded-lg border border-border bg-card p-2 shadow">
            <ThemeToggle className="size-11 p-0" />
            {!onHome && <Link href="/signout" className="inline-flex min-h-11 items-center whitespace-nowrap px-2 !text-inherit">Sign out</Link>}
          </div>
        </details>
      </div>
    </header>
    {children}
    <div className={styles.actions}>{actions}</div>
  </div>;
}
