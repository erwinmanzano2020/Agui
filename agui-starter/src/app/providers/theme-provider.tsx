"use client";

import type { PropsWithChildren } from "react";
import { useEffect } from "react";
import type { ThemeConfig } from "@/lib/ui-config";
import { themeToCssVars } from "@/lib/theme-css";

export type ThemeMode = "light" | "dark";
const STORAGE_KEY = "agui:theme";
const LEGACY_STORAGE_KEY = "agui-theme";
const CHANGE_EVENT = "agui:theme";
const SYSTEM_DARK = "(prefers-color-scheme: dark)";

/** Read initial mode from localStorage or prefers-color-scheme */
export function getInitialMode(): ThemeMode {
  if (typeof window === "undefined") return "light";
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY) ?? window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // Storage may be disabled.
  }
  return window.matchMedia?.(SYSTEM_DARK).matches ? "dark" : "light";
}

function applyMode(mode: ThemeMode) {
  const root = document.documentElement;
  if (mode === "dark") root.classList.add("dark");
  else root.classList.remove("dark");
}

/** Public helper so UI can flip/persist the mode */
export function setThemeMode(mode: ThemeMode) {
  try {
    window.localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // Still apply the selection for this page.
  }
  applyMode(mode);
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: { mode } }));
}

export function subscribeToThemeMode(onMode: (mode: ThemeMode) => void) {
  const media = window.matchMedia?.(SYSTEM_DARK);
  const onSystemChange = () => onMode(getInitialMode());
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === LEGACY_STORAGE_KEY || event.key === null) {
      onMode(getInitialMode());
    }
  };
  const onToggle = (event: Event) => onMode((event as CustomEvent<{ mode: ThemeMode }>).detail.mode);

  window.addEventListener("storage", onStorage);
  window.addEventListener(CHANGE_EVENT, onToggle);
  media?.addEventListener?.("change", onSystemChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(CHANGE_EVENT, onToggle);
    media?.removeEventListener?.("change", onSystemChange);
  };
}

type ThemeProviderProps = PropsWithChildren<{ theme?: ThemeConfig }>;

/**
 * ThemeProvider:
 * - applies dark/light class using persisted preference
 * - listens to storage changes across tabs
 * - writes **brand** CSS vars from optional ThemeConfig (not base palette)
 */
export default function ThemeProvider({ theme, children }: ThemeProviderProps) {
  // Dark/light bootstrap + cross-tab sync
  useEffect(() => {
    applyMode(getInitialMode());
    return subscribeToThemeMode(applyMode);
  }, []);

  // Apply **brand** variables from ThemeConfig (safe across light/dark)
  useEffect(() => {
    if (!theme) return;

    const root = document.documentElement;
    const vars = themeToCssVars(theme);

    const ALLOW = new Set([
      "--agui-primary",
      "--agui-primary-hsl",
      "--agui-accent",
      "--agui-accent-hsl",
      "--agui-ring",
      "--agui-ring-hsl",
      "--agui-ring-alpha",
      "--agui-radius",
      "--tile-bg",
      "--tile-label",
    ]);

    for (const [k, v] of Object.entries(vars)) {
      if (ALLOW.has(k)) root.style.setProperty(k, String(v));
    }
  }, [theme]);

  return <>{children}</>;
}
