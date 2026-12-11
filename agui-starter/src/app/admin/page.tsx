import { notFound } from "next/navigation";
import Link from "next/link";

import { createServerSupabaseClient } from "@/lib/supabase/server";

import PlanLimitsForm from "./plan-limits-form";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("manage_plan_limits", {});
  if (error?.code === "42501") notFound();

  return (
    <main className="mx-auto max-w-3xl space-y-5 p-5 font-sans">
      <h1 className="text-3xl font-semibold">Platform Admin</h1>
      {data && <Link className="inline-block font-semibold underline" href="/admin/users">Users</Link>}
      {data
        ? <PlanLimitsForm defaults={data} />
        : <p role="alert">We couldn’t load plan limits. Refresh this page to try again.</p>}
    </main>
  );
}
