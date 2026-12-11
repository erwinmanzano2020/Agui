import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";

import { EmployeeAccessError } from "@/lib/hr/employees";
import * as hrAccess from "@/lib/hr/access";
import * as employeeIdentity from "@/lib/hr/employee-identity";
import * as employeesServer from "@/lib/hr/employees-server";
import * as supabaseServer from "@/lib/supabase/server";
import { createEmployeeAction } from "../actions";

const HOUSE_ID = "33333333-3333-4333-8333-333333333333";
const BRANCH_ID = "44444444-4444-4444-8444-444444444444";
const ENTITY_ID = "11111111-1111-4111-8111-111111111111";
const ENROLLMENT_ID = "22222222-2222-4222-8222-222222222222";

function enrollmentForm() {
  const form = new FormData();
  form.set("houseId", HOUSE_ID);
  form.set("houseSlug", "demo-house");
  form.set("branch_id", BRANCH_ID);
  form.set("staff_enrollment_id", ENROLLMENT_ID);
  form.set("full_name", "Enrollment Tester");
  form.set("rate_per_day", "500");
  form.set("email", "person@example.com");
  return form;
}

describe("createEmployeeAction boundary error mapping", () => {
  afterEach(() => mock.restoreAll());

  it("does not resolve the identity for an unavailable enrollment in this House", async () => {
    const rpc = mock.fn(async () => ({ data: [], error: null }));
    mock.method(supabaseServer, "createServerSupabaseClient", async () => ({ rpc }) as never);
    mock.method(hrAccess, "requireHrAccessWithBranch", async () => ({ allowed: true, allowedByRole: true }) as never);
    const resolve = mock.method(employeeIdentity, "findOrCreateEntityForEmployee", async () => ({ entityId: ENTITY_ID }));
    const result = await createEmployeeAction({ status: "idle" }, enrollmentForm());
    assert.equal(result.status, "error");
    assert.equal(resolve.mock.callCount(), 0);
    assert.deepEqual(rpc.mock.calls[0].arguments, [
      "hr_pending_staff_enrollments", { p_house: HOUSE_ID, p_submission: ENROLLMENT_ID },
    ]);
  });

  it("requires explicit review when an enrollment matches an existing person", async () => {
    const rpc = async () => ({ data: [{ id: ENROLLMENT_ID }], error: null });
    mock.method(supabaseServer, "createServerSupabaseClient", async () => ({ rpc }) as never);
    mock.method(hrAccess, "requireHrAccessWithBranch", async () => ({ allowed: true, allowedByRole: true }) as never);
    mock.method(employeeIdentity, "lookupEntitiesForEmployee", async () => [{
      entityId: ENTITY_ID, displayName: "Existing Staff", matchedIdentifiers: [], matchConfidence: "single" as const,
    }]);
    const resolve = mock.method(employeeIdentity, "findOrCreateEntityForEmployee", async () => ({ entityId: ENTITY_ID }));
    const result = await createEmployeeAction({ status: "idle" }, enrollmentForm());
    assert.match(result.message ?? "", /run the identity lookup again/);
    assert.equal(resolve.mock.callCount(), 0);
  });

  it("returns explicit permission-denied message for forbidden create", async () => {
    mock.method(supabaseServer, "createServerSupabaseClient", async () => ({}) as never);
    mock.method(hrAccess, "requireHrAccessWithBranch", async () => ({ allowed: true, hasWorkspaceAccess: true } as never));
    mock.method(employeesServer, "createEmployeeForHouseWithAccess", async () => {
      throw new EmployeeAccessError("Not allowed");
    });

    const formData = new FormData();
    formData.set("houseId", HOUSE_ID);
    formData.set("houseSlug", "demo-house");
    formData.set("full_name", "Denied Create");
    formData.set("status", "active");
    formData.set("branch_id", BRANCH_ID);
    formData.set("rate_per_day", "1000");
    formData.set("entity_id", ENTITY_ID);

    const result = await createEmployeeAction({ status: "idle" } as never, formData);

    assert.equal(result.status, "error");
    assert.equal(result.message, "You are not allowed to add employees for this house.");
  });

  it("returns authentication-required when session is missing", async () => {
    mock.method(supabaseServer, "createServerSupabaseClient", async () => null as never);

    const formData = new FormData();
    formData.set("houseId", HOUSE_ID);
    formData.set("houseSlug", "demo-house");
    formData.set("full_name", "Denied Create");
    formData.set("status", "active");
    formData.set("branch_id", BRANCH_ID);
    formData.set("rate_per_day", "1000");
    formData.set("entity_id", ENTITY_ID);

    const result = await createEmployeeAction({ status: "idle" } as never, formData);

    assert.equal(result.status, "error");
    assert.equal(result.message, "Authentication required.");
  });

  it("returns validation error for bad payload", async () => {
    const formData = new FormData();
    formData.set("houseId", HOUSE_ID);
    formData.set("houseSlug", "demo-house");
    formData.set("full_name", "A");
    formData.set("status", "active");
    formData.set("rate_per_day", "-1");

    const result = await createEmployeeAction({ status: "idle" } as never, formData);

    assert.equal(result.status, "error");
    assert.ok(typeof result.message === "string" && result.message.length > 0);
  });

  it("returns generic failure for unexpected create errors", async () => {
    mock.method(supabaseServer, "createServerSupabaseClient", async () => ({}) as never);
    mock.method(hrAccess, "requireHrAccessWithBranch", async () => ({ allowed: true, hasWorkspaceAccess: true } as never));
    mock.method(employeesServer, "createEmployeeForHouseWithAccess", async () => {
      throw new Error("boom");
    });

    const formData = new FormData();
    formData.set("houseId", HOUSE_ID);
    formData.set("houseSlug", "demo-house");
    formData.set("full_name", "Denied Create");
    formData.set("status", "active");
    formData.set("branch_id", BRANCH_ID);
    formData.set("rate_per_day", "1000");
    formData.set("entity_id", ENTITY_ID);

    const result = await createEmployeeAction({ status: "idle" } as never, formData);

    assert.equal(result.status, "error");
    assert.equal(result.message, "Unable to create employee right now.");
  });
});
