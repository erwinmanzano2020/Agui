"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { BusinessMark } from "@/components/ui/business-mark";
import { WorkspaceFrame } from "@/components/layout/workspace-frame";
import styles from "./inventory-workspace.module.css";

const CountContext = createContext<(value?: number) => void>(() => {});
export function PendingCount({ count }: { count?: number }) {
  const update = useContext(CountContext);
  useEffect(() => { update(count); return () => update(undefined); }, [count, update]);
  return null;
}

const productLinks = [["", "Products"], ["/new", "Add product"], ["/bulk", "Bulk edit"], ["/upload", "Upload products"],
  ["/weights", "Set up box weights"], ["/groups", "Product groups"], ["/options", "Catalog settings"]];

export function InventoryNavigation({ slug, name, logo, canManage, pending, branches, children }: {
  slug: string; name: string; logo?: string | null; canManage: boolean; pending?: number;
  branches: { id: string; name: string }[]; children: ReactNode;
}) {
  const pathname = usePathname()?.replace(/\/$/, "");
  const router = useRouter();
  const search = useSearchParams();
  const [badge, setBadge] = useState<number>();
  const home = `/company/${slug}`, root = home + "/operations", inventory = root + "/inventory";
  const trace = pathname === inventory + "/trace";
  const traceView = search.get("view") ?? "card";
  const log = pathname === inventory;
  const products = pathname?.startsWith(inventory + "/products") || pathname === inventory + "/picker-settings";
  const stock = pathname === root + "/stock-planning" || pathname === inventory + "/movements";
  const count = pathname === root + "/physical-count";
  const overview = pathname === inventory + "/overview";
  const branch = branches.find(b => (log ? b.name : b.id) === search.get("branch")) ??
    (log ? undefined : branches.find(b => b.name.toLowerCase() === "hq") ?? branches[0]);
  const branchId = branch ? "?branch=" + branch.id : "";
  const history = inventory + (branch ? "?branch=" + encodeURIComponent(branch.name) : "");
  const links = [
    { label: "Overview", href: inventory + "/overview" + branchId, active: overview },
    ...(canManage ? [
      { label: "Stocks", href: root + "/stock-planning" + branchId, active: stock || trace && traceView === "card" },
      { label: "Transactions", href: history, active: log || trace && traceView !== "card" || !!pathname?.startsWith(inventory + "/returns/") },
    ] : []),
    { label: canManage ? "Count review" : "Physical count", href: root + "/physical-count" + branchId,
      active: count, badge: canManage ? pending ?? badge : undefined },
    ...(canManage ? [{ label: "Products", href: inventory + "/products" + branchId, active: !!products }] : []),
  ];
  function changeBranch(value: string) {
    const next = new URLSearchParams(search.toString());
    for (const key of ["movement", "receipt", "item", "row", "period", "product", "review", "back", "work"]) next.delete(key);
    if (value) next.set("branch", value); else next.delete("branch");
    router.push(pathname + "?" + next);
  }
  const shortcuts = <>
    {products && canManage && <section><h2>Catalog</h2>
      {productLinks.map(([suffix, label]) => <Link key={label} href={inventory + "/products" + suffix + branchId}
        aria-current={pathname === inventory + "/products" + suffix ? "page" : undefined}>{label}</Link>)}
      <Link href={inventory + "/picker-settings"}>Picker settings</Link>
    </section>}
    {canManage && <section><h2>Inventory reports</h2>
      {([["card","Stock Card"],["history","History & Correction"],["alerts","Discrepancy Monitoring"],["report","Production Performance"]]).map(([v,label]) =>
        <Link key={v} href={inventory+"/trace?view="+v+(branch?"&branch="+branch.id:"")} prefetch={false}
          aria-current={trace && traceView===v?"page":undefined}>{label}</Link>)}
    </section>}
    <section><h2>Shortcuts</h2>
      {canManage && stock && <Link href={root + "/stock-planning?settings=forecast" + (branch ? "&branch=" + branch.id : "")}>Forecast settings</Link>}
      <Link href={root + "/hq-station"}>Open ICC <span aria-hidden>↗</span></Link>
    </section>
  </>;
  return <CountContext.Provider value={setBadge}>
    <WorkspaceFrame home={home} title="Inventory" links={links} shortcuts={shortcuts}
      icon={<svg viewBox="0 0 32 32" width="29" height="29" aria-hidden>
        <path fill="#e3fff0" d="m16 1 14 7.6-14 7.7L2 8.6z"/><path fill="#63d3ac" d="M2 10.7 15 18v13L2 23.7z"/>
        <path fill="#f5c870" d="M17 18 30 10.7v13L17 31z"/><path fill="#186047" d="m9 4.8 14 7.6-2 1.1L7 6z"/>
      </svg>}
      tools={<><span className={styles.company}>{name}</span>
        {(overview || trace || stock || count || log || pathname === inventory + "/products") && !!branches.length &&
          <select value={log ? search.get("branch") ?? "" : branch?.id} onChange={e => changeBranch(e.target.value)} aria-label="Branch">
            {log && <option value="">All branches</option>}
            {log && !branch && search.get("branch") && <option value={search.get("branch")!}>{search.get("branch")}</option>}
            {branches.map(b => <option key={b.id} value={log ? b.name : b.id}>{b.name}</option>)}
          </select>}
        <BusinessMark name={name} url={logo} />
      </>}>{children}</WorkspaceFrame>
  </CountContext.Provider>;
}
