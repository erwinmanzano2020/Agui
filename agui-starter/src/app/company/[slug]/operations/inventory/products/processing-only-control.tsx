"use client";

import { useState, useTransition } from "react";
import { saveProcessingOnly } from "../../hq-station/processing/actions";

export function ProcessingOnlyControl({ slug, id, enabled }: { slug: string; id: string; enabled: boolean }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  return <div className="mt-1">
    <label className="inline-flex min-h-10 items-center gap-2 text-sm">
      <input type="checkbox" checked={enabled} disabled={pending} onChange={(event) => {
        const checked = event.target.checked;
        setError("");
        startTransition(async () => {
          try {
            const result = await saveProcessingOnly(slug, id, checked);
            if (result.error) setError(result.error);
          } catch {
            setError("Could not update the product’s dispatch setting.");
          }
        });
      }} />
      Processing only
    </label>
    {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
  </div>;
}
