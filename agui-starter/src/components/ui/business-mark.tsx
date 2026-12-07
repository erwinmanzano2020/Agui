"use client";

import { useState } from "react";

export function BusinessMark({ name, url, localPreview = false }: { name: string; url?: string | null; localPreview?: boolean }) {
  const [failedUrl, setFailedUrl] = useState<string>();
  const initials = name.trim().split(/\s+/).slice(0, 2).map((word) => Array.from(word)[0]).join("").toUpperCase() || "A";
  const showLogo = url && (/^https?:\/\//i.test(url) || (localPreview && url.startsWith("blob:"))) && failedUrl !== url;

  return showLogo ? (
    <span className="inline-flex h-11 max-w-28 shrink-0 items-center justify-center rounded-lg border border-[#c9d0d2] bg-white p-1.5">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="" className="block h-full max-w-full object-contain" onError={() => setFailedUrl(url)} />
    </span>
  ) : (
    <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-lg bg-[var(--brand-soft)] text-sm font-bold text-[var(--brand-action)]">
      {initials}
    </span>
  );
}
