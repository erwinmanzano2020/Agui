import { cache, type ReactNode } from "react";
import { notFound } from "next/navigation";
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

export async function InventoryWorkspace({ slug, children, pending }: { slug: string; children: ReactNode; pending?: number }) {
  const { house, scope } = await inventoryWorkspaceData(slug);
  const name = house.brand_name || house.name || slug;
  return <div className={styles.app} data-inventory-workspace>
    <InventoryNavigation slug={slug} name={name} logo={house.logo_url} canManage={scope.canManage}
      branches={scope.branches} pending={pending}>{children}</InventoryNavigation>
  </div>;
}

export function InventoryToolbar({ title, children }: { title: string; children?: ReactNode }) {
  return <header className={styles.toolbar}><h1>{title}</h1>{children}</header>;
}
