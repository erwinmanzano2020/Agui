"use client";

import { useState } from "react";
import { BusinessMark } from "@/components/ui/business-mark";
import { brandThemes, type BrandTheme } from "@/lib/settings/brand-theme";

export function BrandPreview({ theme, businessName, logoUrl }: {
  theme: BrandTheme;
  businessName: string;
  logoUrl: string;
}) {
  const [appearance, setAppearance] = useState<"light" | "dark">("light");
  const [view, setView] = useState<"station" | "inventory">("station");

  return (
    <section aria-labelledby="brand-preview-title" className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="brand-preview-title" className="text-sm font-semibold">Live preview</h3>
        <div role="group" aria-label="Preview appearance" className="inline-flex rounded-xl border border-border p-1">
          {(["light", "dark"] as const).map((mode) => (
            <button key={mode} type="button" aria-pressed={appearance === mode} onClick={() => setAppearance(mode)}
              className="min-h-11 rounded-lg px-3 text-sm font-medium capitalize aria-pressed:bg-[var(--brand-soft)] aria-pressed:text-[var(--brand-action)]">
              {mode}
            </button>
          ))}
        </div>
      </div>
      <div className="workspace-theme overflow-hidden rounded-2xl border border-[var(--brand-border)] bg-[var(--brand-surface)] text-[var(--brand-text)]"
        data-brand-theme={theme} data-brand-appearance={appearance}>
        <div className="flex items-center gap-3 border-b border-[var(--brand-border)] bg-[var(--brand-card)] p-4">
          <BusinessMark name={businessName} url={logoUrl} localPreview />
          <span className="min-w-0 break-words font-semibold leading-snug [overflow-wrap:anywhere]">{businessName}</span>
        </div>
        <div role="group" aria-label="Preview screen" className="flex flex-wrap gap-1 px-4 pt-3">
          {(["station", "inventory"] as const).map((screen) => (
            <button key={screen} type="button" aria-pressed={view === screen} onClick={() => setView(screen)}
              className="min-h-11 rounded-lg px-3 text-sm font-semibold aria-pressed:bg-[var(--brand-soft)] aria-pressed:text-[var(--brand-action)]">
              {screen === "station" ? "HQ Station" : "Inventory"}
            </button>
          ))}
        </div>
        <div className="space-y-3 p-4">
          <p className="text-xl font-semibold tracking-tight">{view === "station" ? "Receive Stock" : "Stock on hand"}</p>
          <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 ${view === "station" ? "border-[var(--brand-outline)] bg-[var(--brand-soft)]" : "border-[var(--brand-border)] bg-[var(--brand-card)]"}`}>
            <div className="min-w-0">
              <p className="break-words text-sm font-semibold">Premium Jasmine Rice · 25 kg</p>
              <p className="text-sm text-[var(--brand-muted)]">{view === "station" ? "Selected · 12 sacks" : "HQ · 2 sacks"}</p>
            </div>
            {view === "station" && <span aria-hidden="true" className="font-bold text-[var(--brand-action)]">✓</span>}
          </div>
          <div className="rounded-lg bg-[var(--brand-warning-surface)] px-3 py-2 text-sm text-[var(--brand-warning-text)]">
            <span aria-hidden="true">⚠ </span>{view === "station" ? "Reference number missing" : "Low stock · 2 sacks left"}
          </div>
          <div className="flex justify-end">
            <span className="inline-flex min-h-11 items-center rounded-lg bg-[var(--brand-action)] px-4 py-2 text-center text-sm font-semibold text-[var(--brand-on-action)]">
              {view === "station" ? "Review delivery" : "View stock history"}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}

export function BrandThemeOptions({ value, disabled, onChange }: {
  value: BrandTheme;
  disabled: boolean;
  onChange: (theme: BrandTheme) => void;
}) {
  return (
    <fieldset disabled={disabled} className="space-y-2">
      <legend className="text-sm font-semibold">Business theme</legend>
      <div className="grid gap-2 sm:grid-cols-3">
        {brandThemes.map(({ id, label, description }) => (
          <label key={id} className="relative flex min-h-16 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-border px-3 py-2 has-checked:border-[var(--brand-action)] has-checked:bg-[var(--brand-soft)] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-[var(--brand-action)]">
            <input type="radio" name="brand-theme" value={id} checked={value === id} onChange={() => onChange(id)}
              className="sr-only" />
            <span aria-hidden="true" className="workspace-theme grid size-8 shrink-0 place-items-center rounded-lg bg-[var(--brand-action)] font-bold text-[var(--brand-on-action)]" data-brand-theme={id}>
              {value === id && "✓"}
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold">{label}</span>
              <span className="block text-xs text-muted-foreground">{description}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
