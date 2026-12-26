import { cache, type ReactNode } from "react";
import { notFound } from "next/navigation";
import { BusinessMark } from "@/components/ui/business-mark";
import { loadBusinessBySlug } from "@/lib/workspaces/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { InventoryNavigation } from "./inventory-navigation";
import styles from "./inventory-workspace.module.css";

export const inventoryWorkspaceData = cache(async (slug: string) => {
  const [house, supabase] = await Promise.all([loadBusinessBySlug(slug), createServerSupabaseClient()]);
  if (!house) notFound();
  const scope = await supabase.rpc("operations_physical_count_workspace", { p_house: house.id });
  if (scope.error?.code === "42501") notFound();
  if (!scope.data) throw new Error("Could not open Inventory.");
  return { house, supabase, scope: scope.data };
});

export async function InventoryWorkspace({ slug, children, pending, settings }: { slug: string; children: ReactNode; pending?: number; settings?: boolean }) {
  const { house, scope } = await inventoryWorkspaceData(slug);
  const name = house.brand_name || house.name || slug;
  return <div className={styles.app} data-inventory-workspace>
    <header className={styles.header}>
      <BusinessMark name={name} url={house.logo_url} />
      <strong>Inventory</strong>
      <span>{name}</span>
    </header>
    <InventoryNavigation slug={slug} canManage={scope.canManage} pending={pending} settings={settings} />
    <div className={styles.body} role="region" aria-label="Inventory content" tabIndex={0}>{children}</div>
  </div>;
}

export function InventoryToolbar({ title, children }: { title: string; children?: ReactNode }) {
  return <header className={styles.toolbar}><h1>{title}</h1>{children}</header>;
}
