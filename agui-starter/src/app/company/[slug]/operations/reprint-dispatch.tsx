"use client";

import { useEffect, useState } from "react";
import { loadDeviceLastReceipt } from "@/app/hq-device/[slug]/actions";
import type { SavedReleaseReceipt } from "@/lib/db.types";
import { loadSavedReleaseReceipt } from "./hq-station/send/actions";
import { StationDialog, stationSecondary } from "./station-dialog";
import { StationReceipt } from "./station-summary";
import { formatNetKg } from "./quantity-format";

export function ReprintDispatch({ slug, releaseId }: { slug: string; releaseId?: string }) {
  const [open, setOpen] = useState(false);
  const label = releaseId ? "Reprint receipt" : "Reprint last receipt";
  return <>
    <button type="button" className={stationSecondary + " min-h-12 inline-flex items-center gap-2"} onClick={() => setOpen(true)}>
      {!releaseId && <svg aria-hidden="true" focusable="false" width="24" height="24" viewBox="0 0 24 24"
        fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 8V3h12v5M6 17H3V8h18v9h-3M6 14h12v7l-2-1-2 1-2-1-2 1-2-1-2 1zM6 11h1m2 6h6" />
      </svg>}
      {label}
    </button>
    {open && <ReceiptDialog slug={slug} releaseId={releaseId} label={label} close={() => setOpen(false)} />}
  </>;
}

function ReceiptDialog({ slug, releaseId, label, close }: {
  slug: string; releaseId?: string; label: string; close: () => void;
}) {
  const [receipt, setReceipt] = useState<SavedReleaseReceipt>();
  const [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        if (releaseId) {
          const saved = await loadSavedReleaseReceipt(slug, releaseId);
          if (!active) return;
          if (saved) setReceipt(saved);
          else setMessage("This saved receipt is unavailable.");
        } else {
          const result = await loadDeviceLastReceipt(slug);
          if (!active) return;
          if (result.status === "found" && result.receipt) setReceipt(result.receipt);
          else if (result.status === "device") setMessage("This device needs to be paired again.");
          else setMessage("No saved releases on this device yet.");
        }
      } catch {
        if (active) setMessage("Could not load the receipt. Close this window and try again.");
      }
    }
    void load();
    return () => { active = false; };
  }, [slug, releaseId]);

  return <StationDialog title={label} onDismiss={close}>
    {receipt ? <StationReceipt title="Stock released" reference={receipt.id}
      home="" onHome={close} reprint releaseDetails={{
        route: [receipt.branch, receipt.destination].join(" → "),
        releasedAt: receipt.released_at,
        careOf: receipt.handoff?.to ?? null,
      }}>
      <SavedReceiptLines lines={receipt.lines} />
      {receipt.handoff ? <div>
        {receipt.handoff.prepared_by === receipt.handoff.checked_by
          ? <p>Prepared &amp; checked by {receipt.handoff.checked_by}</p>
          : <><p>Prepared by {receipt.handoff.prepared_by}</p><p>Checked by {receipt.handoff.checked_by}</p></>}
      </div> : receipt.dispatcher && <p>Released by {receipt.dispatcher}</p>}
    </StationReceipt> : <p role="status">{message || "Loading saved receipt…"}</p>}
  </StationDialog>;
}

function SavedReceiptLines({ lines }: { lines: SavedReleaseReceipt["lines"] }) {
  return <div>
    <table className="release-items w-full table-fixed text-left text-sm">
      <thead><tr className="border-b border-border">
        <th scope="col" className="w-[20%] py-1 pr-2 text-right">Qty</th>
        <th scope="col" className="w-[23%] py-1 pr-2">UOM</th>
        <th scope="col" className="py-1">Item Description</th>
      </tr></thead>
      {lines.map(({ name, display, net_weight_g }, lineIndex) => {
        // The ledger keeps the original unit labels and entered quantities as display text.
        const counts = net_weight_g == null ? display : display.replace(/ · \d+(?:\.\d+)? kg$/, "");
        const entries = counts.split(/ \+ (?=\d)/);
        return <tbody key={lineIndex} className="border-b border-border align-top">
          {entries.map((entry, index) => {
            const [, quantity, unit] = entry.match(/^(\d+(?:\.\d+)?)\s+(.+)$/) ?? [];
            return <tr key={index}>
              <td className="py-1 pr-2 text-right font-semibold tabular-nums">{quantity ?? ""}</td>
              <td className="py-1 pr-2 [overflow-wrap:anywhere]">{unit ?? entry}</td>
              {index === 0 && <td rowSpan={entries.length} className="py-1 [overflow-wrap:anywhere]">
                {name}
                {net_weight_g != null && <span className="block">{formatNetKg(net_weight_g)} net</span>}
              </td>}
            </tr>;
          })}
        </tbody>;
      })}
    </table>
    <p className="mt-2 font-semibold">Total items: {lines.length}</p>
  </div>;
}
