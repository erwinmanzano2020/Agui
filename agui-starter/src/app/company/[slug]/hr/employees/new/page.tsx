import Link from "next/link";
import { notFound } from "next/navigation";

import { requireAuth } from "@/lib/auth/require-auth";
import { requireHrAccessWithBranch } from "@/lib/hr/access";
import { listBranchesForHouse } from "@/lib/hr/employees-server";

import { CreateEmployeeForm } from "./CreateEmployeeForm";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<{ enrollment?: string | string[] }>;
};

export default async function NewEmployeePage({ params, searchParams }: Props) {
  const { slug } = await params;
  const enrollmentId = (await searchParams)?.enrollment;
  const basePath = `/company/${slug}/hr/employees`;
  const { supabase } = await requireAuth(`${basePath}/new`);

  const { data: house } = await supabase
    .from("houses")
    .select("id, slug, name")
    .eq("slug", slug)
    .maybeSingle();

  if (!house) {
    notFound();
  }
  const access = await requireHrAccessWithBranch(supabase, { houseId: house.id, requiredLevel: "write", writeScope: "branch-set-preflight" });
  if (!access.allowed) notFound();

  if (enrollmentId !== undefined && (
    !access.allowedByRole || typeof enrollmentId !== "string" ||
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(enrollmentId)
  )) notFound();
  const [branchResult, enrollmentResult] = await Promise.all([
    listBranchesForHouse(supabase, house.id, access),
    typeof enrollmentId === "string"
      ? supabase.rpc("hr_pending_staff_enrollments", { p_house: house.id, p_submission: enrollmentId })
      : null,
  ]);
  const enrollment = enrollmentResult?.data?.[0];
  if (enrollmentId && !enrollment) notFound();

  return (
    <div className="space-y-4">
      <div className="text-sm text-muted-foreground">
        <Link href={basePath} className="underline">
          Employees
        </Link>
        {" · "}Add employee
      </div>
      <CreateEmployeeForm
        key={enrollment?.id ?? "manual"}
        houseId={house.id}
        houseSlug={house.slug}
        branches={branchResult.branches}
        branchLoadError={branchResult.error}
        enrollment={enrollment}
        showEnrollment={access.allowedByRole}
      />
    </div>
  );
}
