import Link from "next/link";
import { redirect } from "next/navigation";

import AppTile from "@/components/me/AppTile";
import { BizIcon } from "@/components/me/icons";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { loadTilesForCurrentUser } from "@/lib/tiles/server";
import type { HomeTile } from "@/lib/tiles/types";
import entryTheme from "@/styles/entry-theme.module.css";

type ShortcutTile = Exclude<HomeTile, { kind: "workspace" }>;

function routeForTile(tile: ShortcutTile): string {
  switch (tile.kind) {
    case "loyalty-pass":
      return `/passes/member?businessId=${encodeURIComponent(tile.businessId)}`;
    case "marketplace":
      return "/marketplace";
    case "inbox":
      return "/inbox";
    case "gm-console":
      return "/admin";
    case "start-business":
      return "/company/new";
    default:
      return "/";
  }
}

function TileCard({ tile, href }: { tile: ShortcutTile; href: string }) {
  return (
    <Link
      href={href}
      className="rounded-xl border border-border bg-card p-4 text-card-foreground transition-shadow hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
    >
      <div className="text-base font-medium text-foreground">
        {tile.label}
      </div>
      <div className="text-xs uppercase tracking-wide text-muted-foreground">
        {tile.kind === "loyalty-pass" && "Loyalty"}
        {tile.kind === "marketplace" && "Marketplace"}
        {tile.kind === "inbox" && "Inbox"}
        {tile.kind === "gm-console" && "Console"}
        {tile.kind === "start-business" && "Action"}
      </div>
    </Link>
  );
}

export default async function MePage() {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.auth.getUser();

  if (error || !data?.user) {
    redirect(`/welcome?next=${encodeURIComponent("/me")}`);
  }

  const tiles = await loadTilesForCurrentUser();
  const user = data.user;
  const shortcuts = tiles.home.filter((tile) => tile.kind !== "workspace");

  return (
    <div className={entryTheme.page}>
      <header className="space-y-2">
        <h1 className={entryTheme.title} id="workspaces-heading">Workspaces</h1>
        <p className="break-words text-sm text-muted-foreground">{user.email}</p>
      </header>

      <section className="space-y-3" aria-labelledby="workspaces-heading">
        {tiles.workspaces.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-5 text-sm text-foreground/75">
            No workspaces linked yet.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {tiles.workspaces.map((workspace) => {
              const workspaceLabel = workspace.meta?.label ?? workspace.businessId;
              const workspaceSlug = workspace.meta?.slug ?? workspace.businessId;

              return (
                <AppTile
                  key={workspace.businessId}
                  href={`/company/${workspaceSlug}`}
                  title={workspaceLabel}
                  desc="Open workspace"
                  icon={<BizIcon />}
                  data-testid={`workspace-${workspaceSlug}`}
                />
              );
            })}
          </div>
        )}
      </section>

      {shortcuts.length > 0 ? (
        <section className="space-y-3" aria-labelledby="shortcuts-heading">
          <h2 id="shortcuts-heading" className="text-lg font-semibold">Shortcuts</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {shortcuts.map((tile) => (
              <TileCard key={`${tile.kind}-${"businessId" in tile ? tile.businessId : tile.label}`} tile={tile} href={routeForTile(tile)} />
            ))}
          </div>
        </section>
      ) : null}

      {tiles.marketplace ? (
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold text-foreground">Marketplace</h2>
              <p className="text-sm text-muted-foreground">Discover apps you can request for your stores.</p>
            </div>
            <Link href="/marketplace" className="text-sm font-medium text-primary hover:underline">
              Open Marketplace →
            </Link>
          </div>
        </section>
      ) : null}

    </div>
  );
}
