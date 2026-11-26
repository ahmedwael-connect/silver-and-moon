import type { MetaOverviewResponseDto, PermissionDto } from "@erp/shared";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_CHANGE_LOG_PAGE_SIZE,
  parseChangeLogSearchParams,
  serializeChangeLogSearchParams,
} from "../features/settings/change-log-state";
import { computeEffectiveAccess } from "../features/settings/effective-access";
import {
  countMatrixChanges,
  toggleRolePermission,
  validateNewRoleName,
} from "../features/settings/role-matrix";
import {
  DEFAULT_SECURITY_LOG_PAGE_SIZE,
  parseSecurityLogSearchParams,
  serializeSecurityLogSearchParams,
} from "../features/settings/security-log-state";

describe("M4.5b Pure Admin Frontend Logic Gate (V37–V41)", () => {
  it("V37: toggleRolePermission enforces writes-imply-read and countMatrixChanges computes dirty model count", () => {
    const step1 = toggleRolePermission(undefined, "create", true);
    expect(step1).toEqual({
      canRead: true,
      canCreate: true,
      canUpdate: false,
      canDelete: false,
    });

    const step2 = toggleRolePermission(step1, "delete", true);
    expect(step2).toEqual({
      canRead: true,
      canCreate: true,
      canUpdate: false,
      canDelete: true,
    });

    const step3 = toggleRolePermission(step2, "read", false);
    expect(step3).toEqual({
      canRead: false,
      canCreate: false,
      canUpdate: false,
      canDelete: false,
    });

    expect(
      countMatrixChanges(
        {
          m1: { canRead: true, canCreate: false, canUpdate: false, canDelete: false },
        },
        {
          m1: { canRead: true, canCreate: true, canUpdate: false, canDelete: false },
          m2: { canRead: false, canCreate: false, canUpdate: false, canDelete: false },
        },
      ),
    ).toBe(1);
  });

  it("V38: validateNewRoleName validates pattern, rejects reserved admin, and prevents duplicates", () => {
    expect(validateNewRoleName("", ["sales"])).toEqual({ ok: false, error: "empty" });
    expect(validateNewRoleName("admin", ["sales"])).toEqual({
      ok: false,
      error: "reservedAdmin",
    });
    expect(validateNewRoleName("Sales-Rep", ["sales"])).toEqual({
      ok: false,
      error: "invalidFormat",
    });
    expect(validateNewRoleName("sales", ["sales"])).toEqual({
      ok: false,
      error: "duplicate",
    });
    expect(validateNewRoleName("  warehouse_lead ", ["sales"])).toEqual({
      ok: true,
      role: "warehouse_lead",
    });
  });

  it("V39: computeEffectiveAccess unions permissions with source-role attribution and handles admin", () => {
    const overview: MetaOverviewResponseDto = {
      apps: [
        {
          id: "0000000000000001",
          apiName: "sales",
          label: "Sales",
          models: [
            {
              id: "0000000000000010",
              apiName: "order",
              label: "Order",
              scope: "company",
              revision: 1,
              fieldCount: 2,
            },
            {
              id: "0000000000000011",
              apiName: "quote",
              label: "Quote",
              scope: "company",
              revision: 1,
              fieldCount: 2,
            },
          ],
        },
      ],
    };

    const perms: PermissionDto[] = [
      {
        role: "viewer",
        modelId: "0000000000000010",
        canRead: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
      {
        role: "editor",
        modelId: "0000000000000010",
        canRead: true,
        canCreate: true,
        canUpdate: true,
        canDelete: false,
      },
      {
        role: "other_role",
        modelId: "0000000000000011",
        canRead: true,
        canCreate: true,
        canUpdate: true,
        canDelete: true,
      },
    ];

    const multi = computeEffectiveAccess(["editor", "viewer"], overview, perms);
    expect(multi.isAdmin).toBe(false);
    expect(multi.apps[0]?.models[0]).toMatchObject({
      canRead: true,
      canCreate: true,
      canUpdate: true,
      canDelete: false,
      sources: {
        read: ["editor", "viewer"],
        create: ["editor"],
        update: ["editor"],
        delete: [],
      },
    });
    expect(multi.apps[0]?.models[1]).toMatchObject({
      canRead: false,
      canCreate: false,
      canUpdate: false,
      canDelete: false,
    });

    const adminAccess = computeEffectiveAccess(["admin"], overview, perms);
    expect(adminAccess.isAdmin).toBe(true);
    expect(adminAccess.apps[0]?.models[1]?.canDelete).toBe(true);

    const emptyAccess = computeEffectiveAccess([], overview, perms);
    expect(emptyAccess.isAdmin).toBe(false);
    expect(emptyAccess.apps[0]?.models[0]?.canRead).toBe(false);
  });

  it("V40: change-log URL state codec round-trips valid params and falls back safely on invalid params", () => {
    const qs = serializeChangeLogSearchParams({
      appId: "aabbccddeeff0011",
      modelId: "1122334455667788",
      highestClass: "destructive",
      page: 2,
      size: 50,
    });
    expect(parseChangeLogSearchParams(qs)).toEqual({
      appId: "aabbccddeeff0011",
      modelId: "1122334455667788",
      highestClass: "destructive",
      page: 2,
      size: 50,
      hadInvalidParams: false,
    });

    const bad = new URLSearchParams("appId=bad&class=unknown&page=0&size=999");
    expect(parseChangeLogSearchParams(bad)).toEqual({
      appId: "",
      modelId: "",
      highestClass: "all",
      page: 1,
      size: DEFAULT_CHANGE_LOG_PAGE_SIZE,
      hadInvalidParams: true,
    });
  });

  it("V41: security-log URL state codec round-trips filters and rejects inverted dates or invalid events", () => {
    const qs = serializeSecurityLogSearchParams({
      event: "permissions_updated",
      email: "admin@example.com",
      from: "2026-11-01",
      to: "2026-11-26",
      page: 3,
      size: 100,
    });
    expect(parseSecurityLogSearchParams(qs)).toEqual({
      event: "permissions_updated",
      email: "admin@example.com",
      from: "2026-11-01",
      to: "2026-11-26",
      page: 3,
      size: 100,
      hadInvalidParams: false,
    });

    const bad = new URLSearchParams("event=bogus&from=2026-12-01&to=2026-11-01&page=-1&size=12");
    expect(parseSecurityLogSearchParams(bad)).toEqual({
      event: "all",
      email: "",
      from: "",
      to: "",
      page: 1,
      size: DEFAULT_SECURITY_LOG_PAGE_SIZE,
      hadInvalidParams: true,
    });
  });
});
