// agui-starter/src/components/ui/theme-toggle.tsx
"use client";

import * as React from "react";
import { getInitialMode, setThemeMode, subscribeToThemeMode, type ThemeMode } from "@/app/providers/theme-provider";
import { Button, type ButtonProps } from "@/components/ui/button";
import { MoonIcon, SunIcon } from "@/components/icons/lucide";
import { cn } from "@/lib/utils";

type ThemeToggleProps = {
  iconOnly?: boolean;
} & Omit<ButtonProps, "onClick">;

export function ThemeToggle({ iconOnly = true, className, ...btnProps }: ThemeToggleProps) {
  const [mode, setMode] = React.useState<ThemeMode>("light");

  React.useEffect(() => {
    setMode(getInitialMode());
    return subscribeToThemeMode(setMode);
  }, []);

  const flip = () => {
    setThemeMode(mode === "dark" ? "light" : "dark");
  };

  const label = mode === "dark" ? "Switch to light mode" : "Switch to dark mode";
  const icon = (
    <span
      aria-hidden
      className="relative inline-flex size-9 items-center justify-center"
      suppressHydrationWarning
    >
      <SunIcon
        className={cn(
          "h-full w-full transition-all duration-300",
          mode === "dark"
            ? "scale-0 opacity-0 rotate-90"
            : "scale-100 opacity-100 rotate-0"
        )}
      />
      <MoonIcon
        className={cn(
          "absolute h-full w-full transition-all duration-300",
          mode === "dark"
            ? "scale-100 opacity-100 rotate-0"
            : "scale-0 opacity-0 -rotate-90"
        )}
      />
    </span>
  );

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={flip}
      className={className}
      aria-label={label}
      title={label}
      {...btnProps}
    >
      {icon}
      {!iconOnly && <span className="ml-2" suppressHydrationWarning>{label}</span>}
    </Button>
  );
}

export default ThemeToggle;
