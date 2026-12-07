"use server";

/* eslint-disable @typescript-eslint/no-explicit-any */

import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getServiceSupabase } from "@/lib/supabase-service";
import { slugify } from "@/lib/slug";
import { ensureEntityForUser } from "@/lib/identity/entity-server";
import { evaluatePolicy } from "@/lib/policy/server";
import { emitEvent } from "@/lib/events/server";
import { currentEntityIsGM } from "@/lib/authz/server";
const BUSINESS_KIND_TO_HOUSE_TYPE: Record<string, string> = {
  grocery: "RETAIL",
  cafe: "RETAIL",
  cafe_bar: "RETAIL",
  laundry: "SERVICE",
  pharmacy: "RETAIL",
  restaurant: "RETAIL",
  services: "SERVICE",
  retail: "RETAIL",
};

const FALLBACK_HOUSE_TYPE = "RETAIL";

function normalizeString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function coerceBusinessKind(value: string): string {
  const normalized = value.trim().toLowerCase();
  if (normalized in BUSINESS_KIND_TO_HOUSE_TYPE) {
    return normalized;
  }
  return "retail";
}

type MaybeBusinessRow = { id: string; slug: string | null; name?: string | null };


type BusinessSummary = {
  id: string;
  name: string;
  slug: string | null;
};

type BranchSummary = {
  id: string;
  name: string;
  slug: string | null;
};

export type BusinessCreationWizardInput = {
  name: string;
  slug?: string | null;
  businessType: string;
  logoUrl?: string | null;
  slogan?: string | null;
};

export type BusinessCreationWizardResult =
  | {
      status: "error";
      formError: string;
      code?: number;
      fieldErrors?: Record<string, string | null>;
    }
  | {
      status: "success";
      business: BusinessSummary;
      branch: BranchSummary | null;
    };

function isRelationMissing(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const message = "message" in error ? String((error as { message?: unknown }).message ?? "") : "";
  return message.includes("relation") && message.includes("does not exist");
}

async function slugInUse(supabase: unknown, table: "houses", slug: string): Promise<boolean> {
  const client: any = supabase;
  const { data, error } = await client
    .from(table)
    .select("id")
    .eq("slug", slug)
    .maybeSingle();

  if (error) {
    if (isRelationMissing(error)) {
      return false;
    }
    throw new Error(error.message);
  }

  const row = data as MaybeBusinessRow | null;
  return Boolean(row?.id);
}

async function assertUniqueSlug(supabase: unknown, slug: string): Promise<void> {
  const fromHouses = await slugInUse(supabase, "houses", slug);
  if (fromHouses) {
    throw new Error("Slug is already taken");
  }
}

export async function createBusinessWizard(
  input: BusinessCreationWizardInput,
): Promise<BusinessCreationWizardResult> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.auth.getUser();

  if (error) {
    console.warn("Failed to resolve current user for business wizard", error);
  }

  const user = data?.user ?? null;
  if (!user) {
    return { status: "error", formError: "Unauthorized", code: 401 };
  }

  const allowed = await evaluatePolicy({ action: "houses:create" }, supabase);
  if (!allowed) {
    return { status: "error", formError: "Forbidden", code: 403 };
  }

  const name = normalizeString(input.name);
  const providedSlug = normalizeString(input.slug ?? null);
  const slugCandidate = providedSlug ? slugify(providedSlug) : slugify(name);
  const businessType = coerceBusinessKind(normalizeString(input.businessType || ""));
  const houseType = BUSINESS_KIND_TO_HOUSE_TYPE[businessType] ?? FALLBACK_HOUSE_TYPE;
  const logoUrl = normalizeString(input.logoUrl ?? null);
  const slogan = normalizeString(input.slogan ?? null);
  const writeClient = getServiceSupabase();

  const fieldErrors: Record<string, string | null> = {};
  if (!name) {
    fieldErrors.name = "Business name is required";
  }
  if (!slugCandidate) {
    fieldErrors.slug = "Slug could not be generated";
  }

  if (Object.keys(fieldErrors).length > 0) {
    return { status: "error", formError: "Validation failed", fieldErrors };
  }

  try {
    await assertUniqueSlug(writeClient, slugCandidate);
  } catch (slugError) {
    return {
      status: "error",
      formError: slugError instanceof Error ? slugError.message : "Slug validation failed",
      fieldErrors: { slug: "Slug is already taken" },
    };
  }

  const entityId = await ensureEntityForUser(user, writeClient).catch((entityError) => {
    console.error("Failed to resolve entity for wizard creator", entityError);
    throw entityError;
  });


  const { data: created, error: createError } = await writeClient.rpc("create_business_with_plan", {
    p_account: user.id,
    p_owner: entityId,
    p_name: name,
    p_slug: slugCandidate,
    p_house_type: houseType,
    p_logo_url: logoUrl || undefined,
    p_tagline: slogan || undefined,
  });
  if (createError?.code === "PPL02") {
    return { status: "error", formError: "You’ve used all the business slots for this account. Ask your Agui admin to increase the limit.", code: 409 };
  }
  if (createError?.code === "23505") {
    return { status: "error", formError: "That workspace address is already taken.", fieldErrors: { slug: "Slug is already taken" }, code: 409 };
  }
  if (createError || !created) {
    console.error("Failed to create business with plan", { code: createError?.code, message: createError?.message });
    return { status: "error", formError: "We couldn’t create the business. Try again.", code: 500 };
  }

  const isGM = await currentEntityIsGM(supabase);
  const businessSummary: BusinessSummary = { id: created.id, name, slug: slugCandidate };
  const branch: BranchSummary = { id: created.branchId, name: "Main Branch", slug: slugCandidate + "-main" };

  await Promise.all([
    emitEvent("business:created", "info", {
      businessId: businessSummary.id,
      slug: businessSummary.slug,
      creatorEntityId: entityId,
      isGM,
    }),
    emitEvent("business_created", "info", {
      businessId: businessSummary.id,
      creatorEntityId: entityId,
      isGM,
    }),
    emitEvent("employment:created", "info", {
      businessId: businessSummary.id,
      branchId: branch?.id ?? null,
      entityId,
      roleId: created.roleId,
      employmentId: created.employmentId,
    }),
    emitEvent("tiles:invalidate", "info", { entityId }),
    emitEvent("settings:invalidate", "info", { scope: "BUSINESS", businessId: businessSummary.id }),
    emitEvent(`tiles:user:${user.id}`, "invalidate", {
      reason: "business created",
      businessId: businessSummary.id,
    }),
    emitEvent("audit", "info", {
      action: "business:create",
      businessId: businessSummary.id,
      actorEntityId: entityId,
    }),
    emitEvent("audit", "info", {
      action: "employment:create",
      businessId: businessSummary.id,
      branchId: branch?.id ?? null,
      actorEntityId: entityId,
      subject: {
        businessId: businessSummary.id,
        branchId: branch?.id ?? null,
        entityId,
        roleId: created.roleId,
        employmentId: created.employmentId,
      },
    }),
  ]).catch((eventError) => {
    console.warn("Failed to emit one or more business creation events", eventError);
  });

  console.info("business created", { businessId: businessSummary.id, slug: businessSummary.slug, userId: user.id });

  return {
    status: "success",
    business: businessSummary,
    branch,
  } satisfies BusinessCreationWizardResult;
}
