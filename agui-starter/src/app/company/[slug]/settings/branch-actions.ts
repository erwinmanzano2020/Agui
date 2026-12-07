"use server";

import { revalidatePath } from "next/cache";

import { createServerSupabaseClient } from "@/lib/supabase/server";
import { loadBusinessBySlug } from "@/lib/workspaces/server";

type BranchResult = { ok: true } | { ok: false; message: string; field?: "name" };

async function saveBranch(slug: string, name: string, branchId?: string): Promise<BranchResult> {
  const branchName = typeof name === "string" ? name.trim() : "";
  if (!branchName || [...branchName].length > 80) {
    return { ok: false, field: "name", message: "Enter a branch name with 1 to 80 characters." };
  }

  const business = await loadBusinessBySlug(slug);
  if (!business) return { ok: false, message: "This workspace is unavailable." };

  const supabase = await createServerSupabaseClient();
  const args = { p_house_id: business.id, p_name: branchName };
  const { data, error } = branchId === undefined
    ? await supabase.rpc("create_workspace_branch", args)
    : await supabase.rpc("rename_workspace_branch", { ...args, p_branch_id: branchId });

  if (error?.code === "PBR01") return { ok: false, field: "name", message: "A branch with this name already exists." };
  if (error?.code === "PPL01") return { ok: false, message: "You’ve used all the branch slots for this business. Ask your Agui admin to increase the limit." };
  if (error?.code === "22023") return { ok: false, field: "name", message: "Enter a branch name without special control characters." };
  if (error?.code === "42501") return { ok: false, message: "Only a workspace owner or admin can manage branches." };
  if (error?.code === "PBR02") return { ok: false, message: "This branch is unavailable. Refresh the page and try again." };
  if (error || !data) {
    console.error("Failed to save workspace branch", { houseId: business.id, code: error?.code });
    return { ok: false, message: "We couldn’t save the branch. Try again." };
  }

  const workspacePath = `/company/${business.slug ?? slug}`;
  revalidatePath(`${workspacePath}/settings`);
  revalidatePath(`${workspacePath}/hr/employees/new`);
  revalidatePath(`${workspacePath}/operations`, "layout");
  return { ok: true };
}

export async function addWorkspaceBranch(slug: string, name: string) {
  return saveBranch(slug, name);
}

export async function renameWorkspaceBranch(slug: string, branchId: string, name: string) {
  return saveBranch(slug, name, branchId);
}
