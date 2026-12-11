"use server";

import { revalidatePath } from "next/cache";

import { requireHrAccessWithBranch } from "@/lib/hr/access";
import {
  EmployeeCreateError,
  EmployeeDuplicateIdentityError,
  EmployeeUpdateError,
  type EmployeeCreateInput,
  createEmployeeForHouseWithAccess,
} from "@/lib/hr/employees-server";
import {
  findOrCreateEntityForEmployee,
  lookupEntitiesForEmployee,
  normalizeEmployeeEmail,
  normalizeEmployeePhoneDetails,
} from "@/lib/hr/employee-identity";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { z } from "@/lib/z";
import { DUPLICATE_ACTIVE_EMPLOYEE_MESSAGE, EmployeeAccessError } from "@/lib/hr/employees";

import type { CreateEmployeeState } from "./action-types";

const StatusSchema = z.enum(["active", "inactive"]);
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EmailSchema = z.string().trim().regex(EMAIL_REGEX, "Enter a valid email").optional();
const PhoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[0-9()[\]\s.-]{6,}$/, "Enter a valid phone number")
  .optional();

const CreateEmployeeSchema = z.object({
  houseId: z.string().trim().min(1, "Missing house context"),
  houseSlug: z.string().trim().min(1, "Missing workspace context"),
  full_name: z
    .string()
    .trim()
    .min(2, "Name is required")
    .max(200, "Name is too long"),
  status: StatusSchema.default("active").optional(),
  branch_id: z.string().trim().optional(),
  rate_per_day: z.number(),
  position_title: z.string().trim().max(120, "Position is too long").optional(),
  photo_url: z.string().trim().optional(),
  photo_path: z.string().trim().optional(),
  employee_id: z.string().trim().uuid().optional(),
  staff_enrollment_id: z.string().trim().uuid().optional(),
  email: EmailSchema,
  phone: PhoneSchema,
  entity_id: z.string().trim().uuid().optional(),
});

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function createEmployeeAction(
  _prevState: CreateEmployeeState,
  formData: FormData,
): Promise<CreateEmployeeState> {
  const branchIdRaw = formData.get("branch_id");
  const branchId = typeof branchIdRaw === "string" ? branchIdRaw.trim() : "";
  const emailRaw = formData.get("email");
  const email = typeof emailRaw === "string" ? emailRaw.trim() : "";
  const phoneRaw = formData.get("phone");
  const phone = typeof phoneRaw === "string" ? phoneRaw.trim() : "";
  const entityIdRaw = formData.get("entity_id");
  const entityIdInput = typeof entityIdRaw === "string" ? entityIdRaw.trim() : "";
  const rateRaw = formData.get("rate_per_day");
  const parsedRate =
    typeof rateRaw === "string"
      ? Number.parseFloat(rateRaw)
      : typeof rateRaw === "number"
        ? rateRaw
        : Number.NaN;

  const parsed = CreateEmployeeSchema.safeParse({
    houseId: formData.get("houseId"),
    houseSlug: formData.get("houseSlug"),
    full_name: formData.get("full_name"),
    status: formData.get("status") || "active",
    branch_id: branchId || undefined,
    rate_per_day: parsedRate,
    position_title: typeof formData.get("position_title") === "string" ? String(formData.get("position_title")).trim() || undefined : undefined,
    photo_url: typeof formData.get("photo_url") === "string" ? String(formData.get("photo_url")).trim() || undefined : undefined,
    photo_path: typeof formData.get("photo_path") === "string" ? String(formData.get("photo_path")).trim() || undefined : undefined,
    employee_id: typeof formData.get("employee_id") === "string" ? String(formData.get("employee_id")).trim() || undefined : undefined,
    staff_enrollment_id: typeof formData.get("staff_enrollment_id") === "string" ? String(formData.get("staff_enrollment_id")).trim() || undefined : undefined,
    email: email || undefined,
    phone: phone || undefined,
    entity_id: entityIdInput || undefined,
  });

  if (!parsed.success) {
    const flattened = parsed.error.flatten();
    return {
      status: "error",
      fieldErrors: {},
      message: flattened.formErrors[0] ?? "Fix the highlighted fields and try again.",
    } satisfies CreateEmployeeState;
  }

  if (!Number.isFinite(parsed.data.rate_per_day) || parsed.data.rate_per_day <= 0) {
    return {
      status: "error",
      fieldErrors: { rate_per_day: ["Rate must be greater than 0"] },
      message: "Fix the highlighted fields and try again.",
    } satisfies CreateEmployeeState;
  }

  const normalizedBranchId = parsed.data.branch_id?.trim() || null;
  if (!normalizedBranchId) {
    return {
      status: "error",
      fieldErrors: { branch_id: ["Choose a branch within this workspace"] },
      message: "Fix the highlighted fields and try again.",
    } satisfies CreateEmployeeState;
  }
  if (!UUID_REGEX.test(normalizedBranchId)) {
    return {
      status: "error",
      fieldErrors: { branch_id: ["Choose a branch within this workspace"] },
      message: "Fix the highlighted fields and try again.",
    } satisfies CreateEmployeeState;
  }

  const normalizedEmail = normalizeEmployeeEmail(parsed.data.email ?? null);
  if (parsed.data.email && !normalizedEmail) {
    return {
      status: "error",
      fieldErrors: { email: ["Enter a valid email"] },
      message: "Fix the highlighted fields and try again.",
    } satisfies CreateEmployeeState;
  }

  const normalizedPhone = normalizeEmployeePhoneDetails(parsed.data.phone ?? null);
  if (parsed.data.phone && !normalizedPhone) {
    return {
      status: "error",
      fieldErrors: { phone: ["Enter a valid phone number"] },
      message: "Fix the highlighted fields and try again.",
    } satisfies CreateEmployeeState;
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return { status: "error", message: "Authentication required." };
  }

  const access = await requireHrAccessWithBranch(supabase, {
    houseId: parsed.data.houseId,
    branchId: normalizedBranchId,
    requiredLevel: "write",
  });
  if (!access.allowed) {
    return { status: "error", message: "You are not allowed to add employees for this house." } satisfies CreateEmployeeState;
  }

  let entityId: string | null = parsed.data.entity_id ?? null;
  const hasIdentifierForIdentity =
    Boolean(normalizedEmail) || Boolean(normalizedPhone?.e164) || Boolean(normalizedPhone?.legacyLocal);
  if ((!entityId || parsed.data.staff_enrollment_id) && !hasIdentifierForIdentity) {
    return {
      status: "error",
      message: "Look up an identity with a phone or email before creating an employee.",
      fieldErrors: {
        email: ["Provide a phone or email to link this employee"],
        phone: ["Provide a phone or email to link this employee"],
      },
    } satisfies CreateEmployeeState;
  }
  const identityContact = {
    houseId: parsed.data.houseId,
    email: normalizedEmail,
    phone: normalizedPhone?.e164 ?? null,
  };
  const enrollmentId = parsed.data.staff_enrollment_id;
  const reviewError: CreateEmployeeState = { status: "error", message: "Check the contact details and run the identity lookup again." };
  if (enrollmentId) {
    if (!access.allowedByRole) return { status: "error", message: "You don’t have permission to review staff enrollments." };
    const { data, error } = await supabase.rpc("hr_pending_staff_enrollments", {
      p_house: parsed.data.houseId, p_submission: enrollmentId,
    });
    if (error || !data?.length) return { status: "error", message: "This enrollment is no longer available. Return to Pending Enrollments." };
    try {
      const matches = await lookupEntitiesForEmployee(supabase, identityContact);
      const match = matches.length === 1 ? matches[0] : null;
      const matchedTypes = new Set(match?.matchedIdentifiers.map((item) => item.type));
      if (entityId
        ? !match || match.entityId !== entityId || (Boolean(normalizedEmail) && !matchedTypes.has("EMAIL")) ||
          (Boolean(normalizedPhone) && !matchedTypes.has("PHONE"))
        : matches.length > 0) return reviewError;
    } catch {
      return reviewError;
    }
  }
  if (!entityId) {
    try {
      const entityResult = await findOrCreateEntityForEmployee(supabase, {
        ...identityContact,
        fullName: parsed.data.full_name,
      });
      entityId = entityResult.entityId;
      if (enrollmentId && (!entityId || (await lookupEntitiesForEmployee(supabase, identityContact)).length)) return reviewError;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to link employee identity right now.";
      if (message.toLowerCase().includes("not allowed")) {
        return { status: "error", message: "You are not allowed to create identities for this house." } satisfies CreateEmployeeState;
      }
      console.error("Failed to resolve employee entity", error);
      return {
        status: "error",
        message: message || "Unable to link employee identity right now. Retry the lookup.",
      } satisfies CreateEmployeeState;
    }
  }

  const payload: EmployeeCreateInput = {
    id: parsed.data.employee_id ?? undefined,
    staff_enrollment_id: enrollmentId,
    full_name: parsed.data.full_name,
    status: parsed.data.status ?? "active",
    branch_id: normalizedBranchId,
    rate_per_day: parsed.data.rate_per_day,
    entity_id: entityId,
    position_title: parsed.data.position_title?.trim() || null,
    photo_url: parsed.data.photo_url?.trim() || null,
    photo_path: parsed.data.photo_path?.trim() || null,
  };

  try {
    const created = await createEmployeeForHouseWithAccess(supabase, access, parsed.data.houseId, payload);

    const listPath = `/company/${parsed.data.houseSlug}/hr/employees`;
    revalidatePath(listPath);
    if (enrollmentId) revalidatePath(`${listPath}/enrollments`);

    return { status: "success", createdEmployeeId: created.id, message: "Employee created." } satisfies CreateEmployeeState;
  } catch (error) {
    if (error instanceof EmployeeAccessError) {
      return {
        status: "error",
        message: "You are not allowed to add employees for this house.",
      } satisfies CreateEmployeeState;
    }
    if (error instanceof EmployeeUpdateError) {
      return {
        status: "error",
        message: "Select a branch within this house.",
        fieldErrors: { branch_id: ["Choose a branch for this workspace"] },
      } satisfies CreateEmployeeState;
    }

    if (error instanceof EmployeeDuplicateIdentityError) {
      return {
        status: "error",
        message: DUPLICATE_ACTIVE_EMPLOYEE_MESSAGE,
        conflict: {
          employeeId: error.employeeId,
          code: error.employeeCode,
          fullName: error.employeeName,
        },
        selectedEntityId: entityId,
      } satisfies CreateEmployeeState;
    }

    if (error instanceof EmployeeCreateError) {
      const message =
        error.message.toLowerCase().includes("permission") || error.message.toLowerCase().includes("rls")
          ? "You are not allowed to create employees for this house."
          : error.message;
      return { status: "error", message } satisfies CreateEmployeeState;
    }

    console.error("Failed to create employee", error);
    return { status: "error", message: "Unable to create employee right now." } satisfies CreateEmployeeState;
  }
}
