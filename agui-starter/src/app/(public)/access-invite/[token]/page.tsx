import { notFound, redirect } from "next/navigation";

import { createServerSupabaseClient } from "@/lib/supabase/server";

import { AcceptAccessInviteForm } from "./accept-form";

export const metadata = { referrer: "no-referrer", robots: { index: false, follow: false } };

export default async function AccessInvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[0-9a-f]{64}$/.test(token)) notFound();
  const client = await createServerSupabaseClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) redirect(`/welcome?next=${encodeURIComponent(`/access-invite/${token}`)}`);

  return (
    <main className="mx-auto max-w-lg space-y-4 p-6 font-sans">
      <h1 className="text-2xl font-semibold">Accept your Agui invite</h1>
      <p>Signed in as {user.email}</p>
      <AcceptAccessInviteForm token={token} />
    </main>
  );
}
