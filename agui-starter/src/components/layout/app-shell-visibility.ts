export function operationsStationHome(pathname: string | null): string | null {
  const match = pathname?.match(/^(\/company\/[^/]+\/operations)\/(?:hq-station(?:\/(?:send|processing|device))?|staff-station|inventory(?:\/returns\/[0-9a-f-]+)?|physical-count)\/?$/);
  return match ? `${match[1]}/hq-station` : null;
}

export function isPublicShellBypassPath(pathname: string | null): boolean {
  if (!pathname) return false;

  if (pathname === "/" || pathname === "/welcome" || pathname === "/signin") return true;
  if (pathname.startsWith("/apply") || pathname.startsWith("/auth/")) return true;
  if (/^\/hq-device\/[a-z0-9-]+\/?$/.test(pathname)) return true;

  const kioskPathPattern = /^\/company\/[^/]+\/kiosk(?:\/.*)?$/;
  return kioskPathPattern.test(pathname);
}

// Only determines the surrounding navigation. Access stays with the server layouts and pages.
export function hasWorkspaceNavigation(pathname: string | null): boolean {
  if (!pathname) return false;
  const path = pathname.replace(/\/$/, "");
  if (/^\/company\/[^/]+$/.test(path)) return path !== "/company/new";
  return /^\/company\/[^/]+\/operations\/(?:inventory(?:\/.*)?|physical-count|stock-planning)$/.test(path);
}
