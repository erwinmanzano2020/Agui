"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import styles from "./inventory-workspace.module.css";

const items = [
  { path: "/inventory/overview", label: "Overview", icon: "M3 4h7v7H3zm10 0h8v7h-8zM3 14h18v6H3z" },
  { path: "/stock-planning", label: "Stock & Planning", icon: "M3 3v18m18-18v18M3 11h18M3 20h18M6 5h5v4H6zm8 0h4v4h-4zM6 14h7v4H6z", manage: true },
  { path: "/inventory/movements", label: "Movements", icon: "M4 8h15m-4-4 4 4-4 4M20 16H5m4-4-4 4 4 4", manage: true },
  { path: "/physical-count", label: "Count Review", icon: "M8 5H5v16h14V5h-3m-8-2h8v5H8zm0 11 3 3 5-6" },
  { path: "/inventory/products", label: "Products", icon: "M4 7l8-4 8 4v10l-8 4-8-4V7zm0 0 8 4 8-4m-8 4v10", manage: true },
  { path: "/stock-planning", query: "?settings=forecast#forecast-source", label: "Forecast settings", icon: "M4 7h16M4 12h16M4 17h16M8 5v4m8 1v4m-5 1v4", manage: true },
  { path: "/hq-station", label: "Open ICC", icon: "M4 5h16v12H4zM9 21h6m-3-4v4" },
];

export function InventoryNavigation({ slug, canManage, pending, settings }: { slug: string; canManage: boolean; pending?: number; settings?: boolean }) {
  const current = usePathname()?.replace(/\/$/, "");
  const root = `/company/${slug}/operations`;
  return <aside className={styles.sidebar}>
    <nav aria-label="Inventory navigation">
      <Link href={`/company/${slug}`} className={styles.workspaceBack}><span aria-hidden>←</span> Business Workspace</Link>
      {items.filter((item) => !item.manage || canManage).map(({ path, query, label, icon }) => {
        const href = root + path;
        const active = (current === href && (path !== "/stock-planning" || Boolean(settings) === Boolean(query))) ||
          (path === "/inventory/products" && (current?.startsWith(href + "/") || current === root + "/inventory/picker-settings"))
          || (path === "/inventory/movements" && (current === root + "/inventory" || current?.startsWith(root + "/inventory/returns/")));
        return <Link href={href + (query ?? "")} key={label} aria-current={active ? "page" : undefined}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={icon} /></svg>
          {path === "/physical-count" && !canManage ? "Physical Count" : label}
          {path === "/physical-count" && !!pending && <span className={styles.count}>{pending}</span>}
        </Link>;
      })}
    </nav>
  </aside>;
}
