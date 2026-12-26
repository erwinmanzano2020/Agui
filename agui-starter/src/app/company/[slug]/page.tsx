import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { CashIcon, FinanceIcon, HrIcon, OverviewIcon } from "@/components/workspace/icons";
import { BusinessMark } from "@/components/ui/business-mark";
import { loadUiConfig } from "@/lib/ui-config";
import { loadWorkspaceSectionsForSlug } from "@/lib/tiles/server";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import { badgeSummary, type LauncherAlert } from "./launcher-alerts";
import { loadLauncherInventory } from "./launcher-inventory.server";
import { LauncherBadge, LauncherTools } from "./launcher-tools";
import styles from "./launcher.module.css";

export const dynamic = "force-dynamic";

function InventoryIcon() {
  return <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M3 3v19m18-19v19M3 11h18M3 20h18M6 5h5v4H6zm8-2h4v6h-4zM6 14h7v4H6zm9 1h3v3h-3z" /></svg>;
}

type Tile = { key: string; href: string; label: string; icon: ReactNode; tone: string };

const supportingApps = [
  { key: "overview", label: "Overview", icon: <OverviewIcon />, tone: "slate" },
  { key: "people", label: "HR", icon: <HrIcon />, tone: "plum" },
  { key: "cashiering", label: "Cashiering", icon: <CashIcon />, tone: "teal" },
  { key: "finance", label: "Finance", icon: <FinanceIcon />, tone: "gold" },
] as const;

export default async function CompanyLauncher({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [sections, uiConfig, business] = await Promise.all([
    loadWorkspaceSectionsForSlug(slug), loadUiConfig(), loadBusinessBySlug(slug),
  ]);
  if (!sections) notFound();

  const root = `/company/${slug}/operations`;
  const sectionMap = new Map(sections.sections.map((section) => [section.key, section]));
  const workspaceLabel = business?.brand_name || sections.meta?.label || slug;
  const operations = sectionMap.get("operations");
  const inventory = operations && business ? await loadLauncherInventory(business.id, root)
    : { canManage: false, alerts: [] as LauncherAlert[], unavailable: false };

  const tiles: Tile[] = [];
  if (operations) tiles.push({
    key: "inventory", href: `${root}/inventory/overview`, label: "Inventory", icon: <InventoryIcon />, tone: "teal",
  });
  const hrEnabled = uiConfig.flags?.hr_enabled ?? true;
  for (const app of supportingApps) {
    const section = sectionMap.get(app.key);
    if (section && (app.key !== "people" || hrEnabled)) tiles.push({ ...app, href: section.defaultRoute });
  }

  return <main className={styles.launcher}>
    <header className={styles.header}>
      <div className={styles.identity}>
        <Link href="/me" className={styles.back} aria-label="Workspaces" title="Workspaces">←</Link>
        <BusinessMark name={workspaceLabel} url={business?.logo_url} />
        <div>
          <h1>{workspaceLabel}</h1>
          <p>Business Control Center</p>
        </div>
      </div>
      <LauncherTools alerts={inventory.alerts} unavailable={inventory.unavailable} settings={sectionMap.get("settings")?.defaultRoute} />
    </header>

    {tiles.length > 0 ? <nav className={styles.grid} aria-label="Workspace apps">
      {tiles.map(({ key, href, label, icon, tone }) => {
        const alerts = key === "inventory" ? inventory.alerts : [];
        const badge = badgeSummary(alerts);
        return <Link key={key} href={href} className={styles.tile}
          aria-label={badge.total ? `${label}, ${badge.label}` : undefined}>
          <span className={styles.icon} data-tone={tone}>{icon}<LauncherBadge alerts={alerts} /></span>
          <span>{label}</span>
        </Link>;
      })}
    </nav> : <p className={styles.message}>You don’t have access to any apps for this workspace yet.</p>}
    {!hrEnabled && sectionMap.has("people") && <p className={styles.message}>HR is coming soon for this workspace.</p>}
  </main>;
}
