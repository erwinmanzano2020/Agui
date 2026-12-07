import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";

import * as authz from "@/lib/authz/server";
import * as events from "@/lib/events/server";
import * as identity from "@/lib/identity/entity-server";
import * as policy from "@/lib/policy/server";
import * as supabaseServer from "@/lib/supabase/server";
import * as supabaseService from "@/lib/supabase-service";
import { createBusinessWizard } from "../actions";

const input = { name: "Test Grocery", slug: "test-grocery", businessType: "grocery" };

function setup(options: {
  allowed?: boolean;
  existingSlug?: boolean;
  error?: { code: string; message: string };
} = {}) {
  const rpc = mock.fn(async (name: string, args: Record<string, unknown>) => {
    assert.equal(name, "create_business_with_plan");
    assert.equal(typeof args.p_account, "string");
    return {
      data: options.error ? null : { id: "house-1", branchId: "branch-1", employmentId: "employment-1", roleId: "role-1" },
      error: options.error ?? null,
    };
  });
  const service = {
    rpc,
    from(table: string) {
      assert.equal(table, "houses");
      return { select: () => ({ eq: () => ({ maybeSingle: async () => ({
        data: options.existingSlug ? { id: "existing-house" } : null,
        error: null,
      }) }) }) };
    },
  };
  const session = { auth: { getUser: async () => ({ data: { user: { id: "account-1" } }, error: null }) } };
  mock.method(supabaseServer, "createServerSupabaseClient", async () => session as never);
  mock.method(supabaseService, "getServiceSupabase", () => service as never);
  const permission = mock.method(policy, "evaluatePolicy", async () => options.allowed ?? true);
  mock.method(identity, "ensureEntityForUser", async () => "owner-1");
  mock.method(authz, "currentEntityIsGM", async () => false);
  const emit = mock.method(events, "emitEvent", async () => {});
  return { rpc, permission, emit };
}

describe("createBusinessWizard", () => {
  afterEach(() => mock.restoreAll());

  it("passes the signed-in account and independent owner identity to one creation call", async () => {
    const { rpc, permission, emit } = setup();
    const result = await createBusinessWizard({ ...input, slogan: "Ready", logoUrl: "https://example.com/logo.png" });
    assert.deepEqual(result, {
      status: "success",
      business: { id: "house-1", name: input.name, slug: input.slug },
      branch: { id: "branch-1", name: "Main Branch", slug: "test-grocery-main" },
    });
    assert.deepEqual(permission.mock.calls[0].arguments[0], { action: "houses:create" });
    assert.equal(rpc.mock.callCount(), 1);
    assert.deepEqual(rpc.mock.calls[0].arguments, ["create_business_with_plan", {
      p_account: "account-1", p_owner: "owner-1", p_name: "Test Grocery", p_slug: "test-grocery",
      p_house_type: "RETAIL", p_logo_url: "https://example.com/logo.png", p_tagline: "Ready",
    }]);
    assert(emit.mock.calls.some((call) => (call.arguments as unknown[])[0] === "business_created"));
  });

  it("keeps the existing create permission check", async () => {
    const { rpc } = setup({ allowed: false });
    assert.deepEqual(await createBusinessWizard(input), { status: "error", formError: "Forbidden", code: 403 });
    assert.equal(rpc.mock.callCount(), 0);
  });

  it("rejects a taken slug before creation", async () => {
    const { rpc } = setup({ existingSlug: true });
    const result = await createBusinessWizard(input);
    assert.equal(result.status, "error");
    if (result.status === "error") assert.equal(result.fieldErrors?.slug, "Slug is already taken");
    assert.equal(rpc.mock.callCount(), 0);
  });

  it("shows a quota message and emits no success event when a slot is unavailable", async () => {
    const { rpc, emit } = setup({ error: { code: "PPL02", message: "Business allowance reached" } });
    const result = await createBusinessWizard(input);
    assert.equal(result.status, "error");
    if (result.status === "error") {
      assert.equal(result.code, 409);
      assert.match(result.formError, /used all the business slots/);
    }
    assert.equal(rpc.mock.callCount(), 1);
    assert.equal(emit.mock.callCount(), 0);
  });

  it("reports a concurrent slug conflict on the slug field", async () => {
    setup({ error: { code: "23505", message: "duplicate key" } });
    const result = await createBusinessWizard(input);
    assert.equal(result.status, "error");
    if (result.status === "error") assert.equal(result.fieldErrors?.slug, "Slug is already taken");
  });

  it("returns a safe message for a provisioning failure", async () => {
    const { emit } = setup({ error: { code: "XX000", message: "private SQL error" } });
    assert.deepEqual(await createBusinessWizard(input),
      { status: "error", formError: "We couldn’t create the business. Try again.", code: 500 });
    assert.equal(emit.mock.callCount(), 0);
  });
});
