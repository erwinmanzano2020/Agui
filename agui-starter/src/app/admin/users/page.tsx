import Link from "next/link";
import { notFound } from "next/navigation";

import { AccessInviteForm } from "@/components/auth/access-invite-form";
import { createServerSupabaseClient } from "@/lib/supabase/server";

import { BusinessAccessRequests } from "./business-access-requests";

export const dynamic = "force-dynamic";

export default async function AdminUsersPage() {
  const client = await createServerSupabaseClient();
  const { data } = await client.rpc("manage_plan_limits", {});
  if (!data) notFound();
  const { data: requests, error: requestError } = await client.rpc("list_business_access_requests", {});

  return (
    <main className="mx-auto max-w-3xl space-y-5 p-5 font-sans">
      <Link className="text-sm underline" href="/admin">Platform Admin</Link>
      <h1 className="text-3xl font-semibold">Users</h1>
      {requestError
        ? <p role="alert">We couldn’t load business access requests. Refresh to try again.</p>
        : <BusinessAccessRequests requests={requests ?? []} />}
      <AccessInviteForm />
    </main>
  );
}
