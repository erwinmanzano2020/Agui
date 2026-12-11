"use server";

import { createHash, randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";

import { createServerSupabaseClient } from "@/lib/supabase/server";

type LinkState = { path?: string; message?: string; error?: string };

export async function manageStaffEnrollmentLink(slug: string, _previous: LinkState, form: FormData): Promise<LinkState> {
  const client = await createServerSupabaseClient();
  const { data: house } = await client.from("houses").select("id").eq("slug", slug).maybeSingle();
  if (!house) return { error: "You don’t have access to this business." };

  const intent = form.get("intent");
  const page = `/company/${slug}/hr/employees/enrollments`;
  if (intent === "revoke") {
    const { error } = await client.rpc("hr_revoke_staff_enrollment_link", { p_house: house.id });
    if (error) return { error: "Couldn’t turn off the link. Check your access and try again." };
    revalidatePath(page);
    return { message: "Enrollment link turned off." };
  }
  if (intent !== "create") return { error: "Choose an enrollment link action." };

  const token = randomBytes(32).toString("hex");
  const hash = createHash("sha256").update(token).digest("hex");
  const { error } = await client.rpc("hr_rotate_staff_enrollment_link", { p_house: house.id, p_hash: hash });
  if (error) return { error: "Couldn’t create a link. Check your access and try again." };
  revalidatePath(page);
  return { path: `/enroll/staff/${token}` };
}
