import Link from "next/link";
import { notFound } from "next/navigation";

import { requireAuth } from "@/lib/auth/require-auth";
import type { StaffEnrollment } from "@/lib/db.types";
import { requireHrAccessWithBranch } from "@/lib/hr/access";

import { EnrollmentLink } from "./enrollment-link";

export const dynamic = "force-dynamic";

export default async function StaffEnrollmentsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const employees = `/company/${slug}/hr/employees`;
  const { supabase } = await requireAuth(`${employees}/enrollments`);
  const { data: house } = await supabase.from("houses").select("id").eq("slug", slug).maybeSingle();
  if (!house) notFound();
  const access = await requireHrAccessWithBranch(supabase, { houseId: house.id, requiredLevel: "write" });
  if (!access.allowed || !access.allowedByRole) notFound();

  const [link, list] = await Promise.all([
    supabase.rpc("hr_staff_enrollment_link_status", { p_house: house.id }),
    supabase.rpc("hr_pending_staff_enrollments", { p_house: house.id }),
  ]);
  if (link.error?.code === "42501" || list.error?.code === "42501") notFound();
  const enrollments: StaffEnrollment[] = list.data ?? [];

  return (
    <main className="mx-auto max-w-3xl space-y-5 p-5">
      <Link className="text-sm font-medium underline underline-offset-4" href={employees}>Back to Employees</Link>
      <h1 className="text-2xl font-semibold">Staff Enrollment</h1>
      {link.error
        ? <p role="alert">We couldn’t load the enrollment link. Refresh to try again.</p>
        : <EnrollmentLink slug={slug} expiresAt={link.data} />}
      <section className="space-y-3 rounded-xl border border-border bg-card p-5">
        <h2 className="text-lg font-semibold">Pending Enrollments</h2>
        {list.error ? <p role="alert">We couldn’t load the enrollments. Refresh to try again.</p> : enrollments.length ? (
          <ul className="divide-y divide-border">
            {enrollments.map((entry) => (
              <li className="flex flex-wrap items-center justify-between gap-3 py-3" key={entry.id}>
                <div className="min-w-0 break-words">
                  <p className="font-medium">{entry.full_name}</p>
                  <p className="text-sm text-muted-foreground">{[entry.phone, entry.email].filter(Boolean).join(" · ")}</p>
                </div>
                <Link className="inline-flex min-h-11 items-center font-medium underline underline-offset-4"
                  href={`${employees}/new?enrollment=${entry.id}`}>Review enrollment</Link>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">No pending enrollments.</p>}
      </section>
    </main>
  );
}
