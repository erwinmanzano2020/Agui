import { notFound } from "next/navigation";

import { listBranchesForHouse } from "@/lib/hr/employees-server";
import { createServerSupabaseClient } from "@/lib/supabase/server";

import WorkspaceSettingsForm from "./workspace-settings-form";
import WorkspaceBranches from "./workspace-branches";
import { loadWorkspaceSettings } from "@/lib/settings/workspace";
import { canEditWorkspaceSettings } from "@/lib/settings/workspace-update";
import { loadBusinessBySlug } from "@/lib/workspaces/server";

export const dynamic = "force-dynamic";

async function loadBranchManagement(houseId: string) {
  const client = await createServerSupabaseClient();
  const { data: actorId } = await client.rpc("current_entity_id");
  if (!actorId || !(await canEditWorkspaceSettings(houseId, { client, actorEntityId: actorId }))) return null;
  const [list, usage] = await Promise.all([
    listBranchesForHouse(client, houseId),
    client.rpc("get_plan_usage", { p_house_id: houseId }),
  ]);
  return { ...list, usage: usage.data };
}

export default async function CompanySettingsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const business = await loadBusinessBySlug(slug);
  if (!business) {
    notFound();
  }

  const [workspaceSettings, canEdit, branchManagement] = await Promise.all([
    loadWorkspaceSettings(business.id),
    canEditWorkspaceSettings(business.id),
    loadBranchManagement(business.id),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm uppercase tracking-wide text-muted-foreground">Business</p>
        <h1 className="break-words text-3xl font-semibold tracking-tight text-foreground">{business.name ?? business.slug ?? "Settings"}</h1>
        <p className="text-sm text-muted-foreground">Manage your branches, team access, and branding.</p>
      </div>
      {branchManagement && (
        <WorkspaceBranches
          slug={business.slug ?? slug}
          branches={branchManagement.branches}
          loadFailed={Boolean(branchManagement.error)}
          usage={branchManagement.usage}
        />
      )}
      <WorkspaceSettingsForm
        businessSlug={business.slug ?? slug}
        businessId={business.id}
        businessName={business.name ?? business.slug ?? "Your business"}
        canEdit={canEdit}
        initialValues={workspaceSettings}
      />
    </div>
  );
}
