import { createServerSupabaseClient } from "@/lib/supabase/server";

import { EnrollmentForm } from "./enrollment-form";

export const metadata = {
  title: "Staff Enrollment",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function StaffEnrollmentPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const client = await createServerSupabaseClient();
  const { data: business, error } = /^[a-f0-9]{64}$/.test(token)
    ? await client.rpc("hr_staff_enrollment_business", { p_token: token })
    : { data: null, error: null };
  return (
    <main className="mx-auto max-w-lg px-5 py-12">
      <div className="rounded-2xl border border-border bg-card p-6 shadow-sm">
        <h1 className="text-2xl font-semibold">Staff Enrollment</h1>
        {business ? (
          <>
            <p className="mt-2 text-sm text-muted-foreground">
              Submit your contact details to <strong className="text-foreground">{business}</strong> for staff registration.
            </p>
            <EnrollmentForm token={token} />
          </>
        ) : (
          <p className="mt-3 text-sm" role="status">{error
            ? "We couldn’t check this link. Refresh the page to try again."
            : "This link is no longer active. Ask your employer for a new one."}</p>
        )}
      </div>
    </main>
  );
}
