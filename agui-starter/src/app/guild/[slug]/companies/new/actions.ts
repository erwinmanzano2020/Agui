"use server";

import { getSupabase } from "@/lib/supabase";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getServiceSupabase } from "@/lib/supabase-service";
import { uniqueSlug } from "@/lib/slug";
import { getOrCreateEntityByIdentifier, getCurrentEntity } from "@/lib/auth/entity";

/** Load guild row by slug */
export async function loadGuild(slug: string) {
  const db = getSupabase();
  if (!db) return null;
  const { data } = await db.from("guilds").select("id,slug,name,guild_type").eq("slug", slug).maybeSingle();
  return data ?? null;
}

/** Check if an entity is a member of the guild (any of common roles) */
export async function isGuildMember(entityId: string, guildId: string) {
  const db = await createServerSupabaseClient();
  const roles = [
    "guild_member",
    "guild_master",
    "guild_elder",
    "staff",
    "franchisee",
    "org_admin",
    "agui_user",
  ];
  const { data, error } = await db
    .from("guild_roles")
    .select("role", { head: false })
    .eq("guild_id", guildId)
    .eq("entity_id", entityId)
    .in("role", roles);
  if (error) return false;
  return (data?.length ?? 0) > 0;
}

export type CreateHouseInput = {
  name: string;
  type: "RETAIL" | "MANUFACTURER" | "BRAND" | "SERVICE" | "WHOLESALE" | "DISTRIBUTOR";
  address?: string;
  tax_flags?: string; // JSON string
  seed_parties?: boolean;
  owner_identifier_kind?: "email" | "phone"; // fallback if no current entity
  owner_identifier_value?: string;
};

/** Create House under guild; assign house_owner; optionally seed parties */
export async function createHouse(slug: string, input: CreateHouseInput) {
  const db = await createServerSupabaseClient();

  const guild = await loadGuild(slug);
  if (!guild) throw new Error("Guild not found");

  // Resolve creator entity from current session (required for permission check)
  const actor = await getCurrentEntity();
  if (!actor) throw new Error("No actor entity");

  // Guard: must be a guild member
  const ok = await isGuildMember(actor.id, guild.id);
  if (!ok) throw new Error("Only guild members can create a company");

  // Determine the house owner (default to actor, allow explicit identifier override)
  let ownerEntity = actor;
  if (input.owner_identifier_kind && input.owner_identifier_value) {
    ownerEntity = await getOrCreateEntityByIdentifier(
      input.owner_identifier_kind,
      input.owner_identifier_value,
    );
  }

  // Unique slug
  const slugCandidate = await uniqueSlug(input.name, "houses");

  // Parse JSON-ish, but keep server-safe
  const address_json = input.address ? { line1: input.address } : null;
  let parsedTaxFlags: unknown = null;
  if (input.tax_flags) {
    try {
      parsedTaxFlags = JSON.parse(input.tax_flags);
    } catch {
      parsedTaxFlags = { raw: input.tax_flags };
    }
  }

  // Insert house
  const { data: house, error: e1 } = await db
    .from("houses")
    .insert({
      guild_id: guild.id,
      slug: slugCandidate,
      name: input.name,
      house_type: input.type,
      address_json,
      tax_flags: parsedTaxFlags,
    })
    .select("id,slug,name")
    .single();
  if (e1?.code === "PPL02") throw new Error("You’ve used all the business slots for this account.");
  if (e1) throw new Error(e1.message);

  // The authenticated insert above authorizes this new House before its owner is assigned.
  const { error: e2 } = await getServiceSupabase()
    .from("house_roles")
    .upsert(
      { house_id: house.id, entity_id: ownerEntity.id, role: "house_owner" },
      { onConflict: "house_id,entity_id,role" },
    );
  if (e2) throw new Error(e2.message);

  // Optional seed parties
  if (input.seed_parties) {
    await db.from("parties").insert([
      { scope: "HOUSE", house_id: house.id, slug: "operations", name: "Operations" },
      { scope: "HOUSE", house_id: house.id, slug: "sales", name: "Sales" },
    ]);
  }

  return { ok: true, slug: house.slug, name: house.name };
}
