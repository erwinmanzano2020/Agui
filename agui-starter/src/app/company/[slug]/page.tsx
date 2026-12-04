import Link from "next/link";
import { notFound } from "next/navigation";

import AppTile from "@/components/me/AppTile";
import { CashIcon, FinanceIcon, GearIcon, HrIcon, OverviewIcon, OpsIcon } from "@/components/workspace/icons";
import TileGrid from "@/components/me/TileGrid";
import { loadUiConfig } from "@/lib/ui-config";
import { loadWorkspaceSectionsForSlug } from "@/lib/tiles/server";
import entryTheme from "@/styles/entry-theme.module.css";

const APP_ORDER = ["overview", "people", "cashiering", "finance", "settings"] as const;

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
  const [sections, uiConfig] = await Promise.all([
    loadWorkspaceSectionsForSlug(slug),
    loadUiConfig(),
  ]);

  if (!sections) {
    notFound();
  }

  const hrEnabled = uiConfig.flags?.hr_enabled ?? true;
  const sectionMap = new Map(sections.sections.map((section) => [section.key, section]));
  const workspaceLabel = sections.meta?.label ?? slug;
  const operations = sectionMap.get("operations");

  const tiles = APP_ORDER.flatMap((key) => {
    const section = sectionMap.get(key);
    if (!section) {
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
      <header className="space-y-3">
        <Link href="/me" className="inline-flex min-h-11 items-center gap-2 rounded-sm text-sm font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--entry-focus)]">
          <span aria-hidden="true">←</span> Workspaces
        </Link>
        <div className="space-y-1">
          <h1 className={entryTheme.title}>{workspaceLabel}</h1>
        </div>
      </header>

      {operations && (
        <section className={entryTheme.feature} aria-labelledby="operations-heading">
          <div className="space-y-2">
            <div className="flex items-center gap-2 [&_svg]:fill-current">
              <OpsIcon />
              <h2 id="operations-heading" className="text-xl font-semibold">Operations</h2>
            </div>
            <p className="text-sm text-white/85">Receive, process, and send stock.</p>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Link className={entryTheme.inventory} href={operations.defaultRoute}>View inventory</Link>
            <Link className={entryTheme.launch} href={`/company/${slug}/operations/hq-station`}>
              Open HQ Station <span aria-hidden="true">→</span>
            </Link>
          </div>
        </section>
      )}
      {tiles.length === 0 && !operations ? (
        <div className="rounded-2xl border border-dashed border-border p-6 text-sm text-muted-foreground">
          You don’t have access to any apps for this workspace yet.
        </div>
      ) : tiles.length > 0 ? (
        <TileGrid className="md:!grid-cols-2 lg:!grid-cols-3">{tiles}</TileGrid>
      ) : null}
    </div>
  );
}
