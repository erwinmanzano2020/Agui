import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { hasWorkspaceNavigation, isPublicShellBypassPath, operationsStationHome } from "@/components/layout/app-shell-visibility";

describe("app shell visibility", () => {
  it("uses the private HQ shell only on station routes", () => {
    const root = "/company/demo/operations";
    for (const suffix of ["hq-station", "hq-station/send", "hq-station/processing", "staff-station/", "inventory", "inventory/returns/00000000-0000-0000-0000-000000000001", "physical-count"]) {
      const route = `${root}/${suffix}`;
      assert.equal(operationsStationHome(route), `${root}/hq-station`);
      assert.equal(isPublicShellBypassPath(route), false);
    }
    assert.equal(operationsStationHome("/company/demo/hr"), null);
    assert.equal(operationsStationHome(`${root}/hq-station/other`), null);
  });
  it("bypasses dashboard chrome for sign-in and its existing public routes", () => {
    assert.equal(isPublicShellBypassPath("/welcome"), true);
    assert.equal(isPublicShellBypassPath("/signin"), true);
    assert.equal(isPublicShellBypassPath("/auth/callback"), true);
    assert.equal(isPublicShellBypassPath("/apply"), true);
    assert.equal(isPublicShellBypassPath("/me"), false);
  });

  it("bypasses shell chrome for kiosk routes", () => {
    assert.equal(isPublicShellBypassPath("/company/demo/kiosk"), true);
    assert.equal(isPublicShellBypassPath("/company/demo/kiosk/setup"), true);
  });

  it("keeps non-kiosk company routes private", () => {
    assert.equal(isPublicShellBypassPath("/company/demo"), false);
    assert.equal(isPublicShellBypassPath("/company/demo/hr"), false);
  });
});

describe("workspace navigation", () => {
  const company = "/company/demo";
  it("shows only the workspace navigation on the launcher and Inventory pages", () => {
    for (const suffix of ["", "/", "/operations/inventory", "/operations/inventory/overview",
      "/operations/inventory/products/123/edit", "/operations/inventory/returns/123",
      "/operations/stock-planning/", "/operations/physical-count"]) {
      const route = company + suffix;
      assert.equal(hasWorkspaceNavigation(route), true, route);
      assert.equal(isPublicShellBypassPath(route), false, route);
    }
  });

  it("preserves station, account, and other app layouts", () => {
    for (const route of [null, "/me", "/company/new/", "/hq-device/demo", company + "/hr",
      company + "/operations/staff-station", company + "/operations/hq-station/send",
      company + "/operations/inventory-other", company + "/operations/physical-count/extra"]) {
      assert.equal(hasWorkspaceNavigation(route), false, String(route));
    }
  });
});
