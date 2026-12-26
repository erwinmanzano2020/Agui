import type { ReactNode } from "react";
import { InventoryWorkspace } from "../inventory-workspace";

export default async function Layout({ params, children }: { params: Promise<{ slug: string }>; children: ReactNode }) {
  const { slug } = await params;
  return <InventoryWorkspace slug={slug}>{children}</InventoryWorkspace>;
}
