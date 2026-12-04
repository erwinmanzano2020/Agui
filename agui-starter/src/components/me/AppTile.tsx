import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type AppTileProps = {
  href: string;
  title: string;
  desc?: string;
  icon?: ReactNode;
  featured?: boolean;
  "data-testid"?: string;
};

export default function AppTile({
  href,
  title,
  desc,
  icon,
  featured,
  ...rest
}: AppTileProps) {
  return (
    <Link
      href={href}
      className={cn(
        "group flex items-center gap-4 rounded-xl border bg-card p-4 text-card-foreground shadow-sm transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--entry-focus)] sm:p-5",
        featured ? "border-[var(--entry-focus)]" : "border-border",
      )}
      {...rest}
    >
      {icon ? (
        <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-lg bg-[color-mix(in_srgb,var(--agui-primary)_22%,var(--card))] [&_svg]:fill-current">
          {icon}
        </span>
      ) : null}
      <span className="min-w-0 flex-1">
        <span className="block wrap-anywhere font-semibold underline-offset-4 group-hover:underline group-focus-visible:underline">{title}</span>
        {desc ? <span className="mt-1 block text-sm text-muted-foreground">{desc}</span> : null}
      </span>
      <span aria-hidden="true" className="shrink-0 text-muted-foreground">→</span>
    </Link>
  );
}
