"use client";

import Link from "next/link";
import type { KeyboardEvent } from "react";
import { SettingsIcon } from "@/components/icons/lucide";
import ThemeToggle from "@/components/ui/theme-toggle";
import { badgeSummary, type LauncherAlert } from "./launcher-alerts";
import styles from "./launcher.module.css";

export function LauncherBadge({ alerts }: { alerts: LauncherAlert[] }) {
  const badge = badgeSummary(alerts);
  return badge.total > 0
    ? <span aria-hidden className={styles.badge} data-level={badge.level}>{badge.total > 99 ? "99+" : badge.total}</span>
    : null;
}

function closeOnEscape(event: KeyboardEvent<HTMLDetailsElement>) {
  if (event.key !== "Escape" || !event.currentTarget.open) return;
  event.preventDefault();
  event.currentTarget.open = false;
  event.currentTarget.querySelector("summary")?.focus();
}

export function LauncherTools({ alerts, unavailable, settings }: {
  alerts: LauncherAlert[];
  unavailable: boolean;
  settings?: string;
}) {
  const badge = badgeSummary(alerts);
  return <div className={styles.tools}>
    <details name="workspace-tools" onKeyDown={closeOnEscape}>
      <summary aria-label={badge.label ? `Needs Attention, ${badge.label}` : "Needs Attention"}
        title="Needs Attention" className={styles.tool}>
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7"
          strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0" />
        </svg>
        <LauncherBadge alerts={alerts} />
      </summary>
      <section className={styles.menu} aria-label="Needs Attention">
        <h2>Needs Attention</h2>
        {unavailable && <p>Some items could not be checked. Reopen Home to try again.</p>}
        {!alerts.length && !unavailable && <p>You’re all caught up.</p>}
        {alerts.length > 0 && <ul className={styles.notices}>
          {alerts.map((alert) => <li key={`${alert.app}:${alert.branch}:${alert.href}:${alert.level}`}>
            <Link href={alert.href}>
              <span className={styles.noticeLevel} data-level={alert.level}>{alert.level === "urgent" ? "Urgent" : "Pending"}</span>
              <span>{alert.count} {alert.label}<small>{alert.branch}</small></span>
              <span aria-hidden>→</span>
            </Link>
          </li>)}
        </ul>}
      </section>
    </details>
    <details name="workspace-tools" onKeyDown={closeOnEscape}>
      <summary aria-label="Settings" title="Settings" className={styles.tool}><SettingsIcon aria-hidden /></summary>
      <section className={styles.menu} aria-label="Settings">
        {settings && <Link href={settings}>Workspace settings</Link>}
        <div className={styles.appearance}><span>Appearance</span><ThemeToggle /></div>
        <Link href="/signout">Sign out</Link>
      </section>
    </details>
  </div>;
}
