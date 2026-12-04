"use client";

import { useActionState, useState } from "react";
import { StationDialog } from "../../station-dialog";
import { stationPrimary, stationSecondary } from "../../station-controls";
import { changeProductLifecycle, type LifecycleAction, type LifecycleResult } from "./lifecycle-actions";

type Product = { id: string; name: string; archived: boolean; can_delete: boolean };
const choices = {
  archive: { label: "Archive", title: "Archive product?", detail: "This hides it from Receive and Send. Stock and movement history stay in Inventory. Restore the product to move any remaining stock." },
  restore: { label: "Restore", title: "Restore product?", detail: "This makes the product available in Receive and Send again." },
  delete: { label: "Delete", title: "Delete unused product?", detail: "This permanently removes the product. It can only be deleted while it has no stock, movements, or linked records." },
};

function ConfirmChange({ slug, product, action, onDismiss }: {
  slug: string; product: Product; action: LifecycleAction; onDismiss: () => void;
}) {
  const change = changeProductLifecycle.bind(null, slug, product.id, action, product.archived);
  const [state, submit, pending] = useActionState<LifecycleResult, FormData>(change, {});
  const { label, title, detail } = choices[action];
  return <StationDialog title={title} onDismiss={pending ? undefined : onDismiss}>
    <form action={submit} className="space-y-4">
      <p className="break-words font-semibold">{product.name}</p>
      <p>{detail}</p>
      {state.error && <p role="alert" className="text-red-700 dark:text-red-300">{state.error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={stationSecondary} onClick={onDismiss} disabled={pending} data-dialog-initial-focus>Cancel</button>
        <button className={`${stationPrimary}${action === "delete" ? " !bg-red-700 !text-white" : ""}`} disabled={pending}>
          {pending ? "Saving…" : label}
        </button>
      </div>
    </form>
  </StationDialog>;
}

export function ProductLifecycle({ slug, product }: { slug: string; product: Product }) {
  const [action, setAction] = useState<LifecycleAction | null>(null);
  const toggle = product.archived ? "restore" : "archive";
  return <>
    <button type="button" className={stationSecondary} aria-label={`${choices[toggle].label} ${product.name}`} onClick={() => setAction(toggle)}>
      {choices[toggle].label}
    </button>
    {product.can_delete && <button type="button" className={`${stationSecondary} text-red-700 dark:text-red-300`}
      aria-label={`Delete ${product.name}`} onClick={() => setAction("delete")}>Delete</button>}
    {action && <ConfirmChange slug={slug} product={product} action={action} onDismiss={() => setAction(null)} />}
  </>;
}
