"use client";

import { useState, type ReactNode } from "react";

export type InventoryTableRow = { key: string; label: string; subtitle?: string; cells: ReactNode; itemAction?: ReactNode; children: InventoryTableRow[] };

export function InventoryTreeRows({ rows, initiallyOpen = [] }: { rows: InventoryTableRow[]; initiallyOpen?: string[] }) {
  const [expanded, setExpanded] = useState(() => new Set(initiallyOpen));
  function toggle(key: string, children: InventoryTableRow[]) {
    setExpanded((previous) => {
      const next = new Set(previous);
      function close(rows: InventoryTableRow[]) {
        rows.forEach((row) => {
          next.delete(row.key);
          close(row.children);
        });
      }
      if (next.delete(key)) close(children);
      else next.add(key);
      return next;
    });
  }
  function render(entries: InventoryTableRow[], depth = 0): ReactNode {
    return entries.map(({ key, label, subtitle, cells, itemAction, children }) => {
      const open = expanded.has(key);
      return <TreeRow key={key} label={label} subtitle={subtitle} cells={cells} itemAction={itemAction}
        depth={depth} open={open} toggle={children.length ? () => toggle(key, children) : undefined}>
        {open && render(children, depth + 1)}
      </TreeRow>;
    });
  }
  return <tbody>{render(rows)}</tbody>;
}

function TreeRow({ label, subtitle, cells, itemAction, depth, open, toggle, children }: Omit<InventoryTableRow, "key" | "children"> & {
  depth: number; open: boolean; toggle?: () => void; children: ReactNode;
}) {
  return <>
    <tr className={depth === 0 ? "bg-muted/30" : undefined}>
      <th scope="row" style={{ paddingInlineStart: `${0.875 + depth * 1.25}rem` }}>
        {toggle ? <button type="button" onClick={toggle} aria-expanded={open}
          className="inline-flex min-h-10 items-center gap-2 rounded px-1 text-left font-semibold hover:bg-muted">
          <span aria-hidden="true">{open ? "▾" : "▸"}</span>{label}
        </button> : itemAction ?? <span className="inline-flex min-h-10 items-center px-1">{label}</span>}
        {subtitle && <small className="block px-1 font-normal text-muted-foreground">{subtitle}</small>}
      </th>
      {cells}
    </tr>
    {children}
  </>;
}
