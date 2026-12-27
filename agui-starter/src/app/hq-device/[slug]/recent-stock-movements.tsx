"use client";

import { useEffect, useState } from "react";
import { StationDialog } from "@/app/company/[slug]/operations/station-dialog";
import { formatNetKg, formatStockQuantity } from "@/app/company/[slug]/operations/quantity-format";
import type { PickerProduct } from "@/app/company/[slug]/operations/types";
import type { StationStockItem, StationStockMovement } from "@/lib/db.types";
import { loadDeviceStockItem } from "./actions";

const timestamp = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });

export function MovementList({ product, branch, movements }: {
  product: PickerProduct; branch: string; movements: StationStockMovement[];
}) {
  return movements.length ? <ul className="divide-y divide-border">
    {movements.map((entry, index) => <li key={entry.at + "/" + index} className="flex flex-wrap justify-between gap-2 py-3">
      <p>{entry.label} <strong>{formatStockQuantity(product, entry.quantity, entry.unit)}</strong>
        {entry.weightG != null && ` · ${formatNetKg(entry.weightG)} net`}
        {entry.destination && (entry.label === "Sent" ? " to " : " from ") + entry.destination}</p>
      <time className="text-sm text-muted-foreground" dateTime={entry.at}>{timestamp.format(new Date(entry.at))}</time>
    </li>)}
  </ul> : <p>No item movements recorded in Agui at {branch}.</p>;
}

export function RecentStockMovements({ product, branch, slug, close }: {
  product: PickerProduct; branch: string; slug: string; close: () => void;
}) {
  const [detail, setDetail] = useState<StationStockItem | null>();
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    void loadDeviceStockItem(slug, product.id).then((data) => {
      if (active) setDetail(data);
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [slug, product.id]);

  return <StationDialog title="Recent movements" subtitle={product.name + " · " + branch} onDismiss={close}>
    {error ? <p role="alert">Could not open recent movements. Close and try again.</p>
      : detail === undefined ? <p role="status">Loading recent movements…</p>
      : detail === null ? <p>This item is unavailable on this device.</p>
      : <MovementList product={product} branch={branch} movements={detail.recent ?? (detail.latest ? [detail.latest] : [])} />}
  </StationDialog>;
}
