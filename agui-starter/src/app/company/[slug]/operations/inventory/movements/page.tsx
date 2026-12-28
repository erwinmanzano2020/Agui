import { notFound, redirect } from "next/navigation";
import { inventoryWorkspaceData } from "../../inventory-workspace";

// Preserve existing report links, including selected rows, date ranges and periods.
export default async function MovementSummaryPage({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ slug }, filters] = await Promise.all([params, searchParams]);
  const { scope } = await inventoryWorkspaceData(slug);
  if (!scope.canManage || (filters.branch && !scope.branches.some(branch => branch.id === filters.branch))) notFound();
  const query = new URLSearchParams({ view: "movements" });
  for (const key of ["branch", "q", "category", "kind", "from", "to", "compareFrom", "compareTo", "row", "period"]) {
    const value = filters[key];
    if (typeof value === "string" && value) query.set(key, value);
  }
  redirect(`/company/${slug}/operations/stock-planning?${query}`);
}
