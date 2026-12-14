import Link from "next/link";
import { notFound } from "next/navigation";

import AppTile from "@/components/me/AppTile";
import { CashIcon, FinanceIcon, GearIcon, HrIcon, OverviewIcon, OpsIcon } from "@/components/workspace/icons";
import TileGrid from "@/components/me/TileGrid";
import { loadUiConfig } from "@/lib/ui-config";
import { loadWorkspaceSectionsForSlug } from "@/lib/tiles/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import { BusinessMark } from "@/components/ui/business-mark";
import entryTheme from "@/styles/entry-theme.module.css";

const APP_ORDER = ["overview", "people", "cashiering", "finance", "settings"] as const;
const launcherGrid = "md:!grid-cols-2 lg:!grid-cols-3 [&>*]:min-h-28 max-sm:[&>a]:gap-2 max-sm:[&>a]:p-3";

type SectionKey = (typeof APP_ORDER)[number];

type TileDefinition = {
  key: SectionKey;
  label: string;
  desc: string;
  icon: JSX.Element;
};

const TILE_DEFINITIONS: Record<SectionKey, TileDefinition> = {
  overview: {
    key: "overview",
    label: "Overview",
    desc: "Workspace overview",
    icon: <OverviewIcon />,
  },
  cashiering: {
    key: "cashiering",
    label: "Cashiering",
    desc: "Shift close & drop verification",
    icon: <CashIcon />,
  },
  people: {
    key: "people",
    label: "HR",
    desc: "People, time & payroll",
    icon: <HrIcon />,
  },
  finance: {
    key: "finance",
    label: "Finance",
    desc: "Ledger & payroll finance",
    icon: <FinanceIcon />,
  },
  settings: {
    key: "settings",
    label: "Settings",
    desc: "Workspace settings",
    icon: <GearIcon />,
  },
};

export const dynamic = "force-dynamic";

export default async function CompanyLauncher({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [sections, uiConfig, business] = await Promise.all([
    loadWorkspaceSectionsForSlug(slug),
    loadUiConfig(),
    loadBusinessBySlug(slug),
  ]);

  if (!sections) {
    notFound();
  }

  const hrEnabled = uiConfig.flags?.hr_enabled ?? true;
  const sectionMap = new Map(sections.sections.map((section) => [section.key, section]));
  const workspaceLabel = business?.brand_name || sections.meta?.label || slug;
  const operations = sectionMap.get("operations");

  const canPlan = operations && business
    ? (await (await createServerSupabaseClient()).rpc("operations_get_picker", { p_house: business.id })).data?.can_manage
    : false;
  const tiles = APP_ORDER.flatMap((key) => {
    const section = sectionMap.get(key);
    if (!section || key === "settings") {
      return [];
    }
    if (key === "people" && !hrEnabled) {
      return [
        <div
          key={`${key}-coming-soon`}
          className="rounded-xl border border-dashed border-border bg-card p-5 text-sm text-muted-foreground"
        >
          HR is coming soon for this workspace.
        </div>,
      ];
    }

    const definition = TILE_DEFINITIONS[key];
    return [
      <AppTile
        key={key}
        href={section.defaultRoute}
        title={definition.label}
        desc={definition.desc}
        icon={definition.icon}
      />,
    ];
  });

  return (
    <div className={entryTheme.page}>
      <header className="space-y-2 border-b border-border pb-4">
        <Link href="/me" className="inline-flex min-h-11 items-center gap-2 rounded-sm text-sm font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--entry-focus)]">
          <span aria-hidden="true">←</span> Workspaces
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <BusinessMark name={workspaceLabel} url={business?.logo_url} />
            <h1 className="break-words text-2xl font-semibold tracking-tight sm:text-3xl">{workspaceLabel}</h1>
          </div>
          {sectionMap.has("settings") && <Link className="inline-flex min-h-11 items-center rounded-lg border border-border bg-card px-3 font-medium"
            href={sectionMap.get("settings")!.defaultRoute}>Workspace settings</Link>}
        </div>
      </header>

      {operations || tiles.length > 0 ? (
        <div className="grid gap-3">
          {operations && (
            <section className="space-y-3" aria-labelledby="operations-heading">
              <h2 id="operations-heading" className="text-base font-semibold">Operations</h2>
              <TileGrid className={launcherGrid}>
                <AppTile href={`/company/${slug}/operations/hq-station`} title="Inventory Control Center" desc="Receive, process, and send stock" icon={<OpsIcon />} />
                <AppTile href={operations.defaultRoute} title="Inventory" desc="View available stock" icon={<OverviewIcon />} />
                {canPlan && <AppTile href={`/company/${slug}/operations/stock-planning`} title="Planning &amp; Intelligence"
                  desc="See shortages and plan supply" icon={<OpsIcon />} />}
                <AppTile href={`${operations.defaultRoute}#movement-history`} title="Movement history" desc="Receipts, dispatches, batches" icon={<OverviewIcon />} />
              </TileGrid>
            </section>
          )}
          {tiles.length > 0 && <TileGrid className={launcherGrid}>{tiles}</TileGrid>}
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-border p-6 text-sm text-muted-foreground">
          You don’t have access to any apps for this workspace yet.
        </div>
      )}
    </div>
  );
}
