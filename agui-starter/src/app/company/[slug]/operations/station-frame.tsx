import Link from "next/link";
import type { ReactNode } from "react";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import styles from "./station-frame.module.css";

export function StationFrame({ home, onHome, title, summary, change, children, actions }: {
  home: string;
  onHome?: () => void;
  title: string;
  summary: ReactNode;
  change?: ReactNode;
  children: ReactNode;
  actions: ReactNode;
}) {
  return <div className={styles.frame}>
    <header className={styles.header}>
      {onHome ? <button type="button" onClick={onHome} className="inline-flex min-h-11 shrink-0 items-center text-sm font-semibold">
        <span aria-hidden="true" className="mr-1">‹</span> HQ Station
      </button> : <Link href={home} className="inline-flex min-h-11 shrink-0 items-center text-sm font-semibold !text-inherit">
        <span aria-hidden="true" className="mr-1">‹</span> HQ Station
      </Link>}
      <h1 className="shrink-0 text-lg font-semibold">{title}</h1>
      <p className="min-w-0 flex-1 basis-full break-words text-sm sm:basis-auto">{summary}</p>
      {change}
      <details className={styles.menu}>
        <summary aria-label="Station options" className="grid size-11 cursor-pointer list-none place-items-center rounded-lg border border-border text-lg">⋯</summary>
        <div className="absolute right-0 z-20 mt-1 flex min-w-32 items-center gap-2 rounded-lg border border-border bg-card p-2 shadow">
          <ThemeToggle className="size-11 p-0" />
          {!onHome && <Link href="/signout" className="inline-flex min-h-11 items-center whitespace-nowrap px-2 !text-inherit">Sign out</Link>}
        </div>
      </details>
    </header>
    {children}
    <div className={styles.actions}>{actions}</div>
  </div>;
}
