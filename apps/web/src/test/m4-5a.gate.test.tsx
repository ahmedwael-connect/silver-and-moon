import { type AdminUserDto, ERROR_CODES, PASSWORD_MIN_LENGTH } from "@erp/shared";
import { describe, expect, it, vi } from "vitest";
import { mapAdminError } from "@/features/settings/admin-errors";
import {
  DEFAULT_GENERATED_PASSWORD_LENGTH,
  generateSecurePassword,
  PASSWORD_DIGITS,
  PASSWORD_LOWERCASE,
  PASSWORD_SYMBOLS,
  PASSWORD_UPPERCASE,
  uniformRandomIndex,
} from "@/features/settings/password-generator";
import { evaluateSelfAction, getSelfActionRedirect } from "@/features/settings/self-protection";
import {
  buildCreateUserPayload,
  buildProfilePatch,
  isCompaniesSectionDirty,
  isProfileSectionDirty,
  isRolesSectionDirty,
  isStatusSectionDirty,
  mergeRoleSuggestions,
  normalizeRoleList,
  normalizeRoleName,
  validateCompanyAssignment,
  validateCreateUserForm,
  validateRoleName,
} from "@/features/settings/user-form";
import {
  DEFAULT_USERS_PAGE_SIZE,
  parseUsersListState,
  serializeUsersListState,
  usersListStateToApiQuery,
} from "@/features/settings/users-list-state";
import { ApiError } from "@/lib/errors";
import { i18n } from "@/lib/i18n";

const t = i18n.t.bind(i18n);

function makeUser(overrides: Partial<AdminUserDto> = {}): AdminUserDto {
  return {
    id: overrides.id ?? "u-1",
    email: overrides.email ?? "alice@example.com",
    displayName: overrides.displayName ?? "Alice Admin",
    isActive: overrides.isActive ?? true,
    roles: overrides.roles ?? ["admin", "sales"],
    companies: overrides.companies ?? [
      { id: "c-1", code: "MAIN", name: "Main Co", isDefault: true },
      { id: "c-2", code: "BR1", name: "Branch 1", isDefault: false },
    ],
    createdAt: overrides.createdAt ?? "2026-01-01T00:00:00.000Z",
    lastLoginAt: overrides.lastLoginAt ?? "2026-03-01T12:00:00.000Z",
  };
}

describe("M4.5a Pure Admin Frontend Logic Gate (V32–V36)", () => {
  it("V32: password generator uses crypto.getRandomValues with rejection sampling, never Math.random, satisfies policy", () => {
    const mathRandomSpy = vi.spyOn(Math, "random");

    // 1. Default generation satisfies length=20, all 4 classes, no ambiguous chars (0,O,o,1,l,I)
    for (let i = 0; i < 20; i += 1) {
      const pw = generateSecurePassword({ email: "admin@example.com" });
      expect(pw).toHaveLength(DEFAULT_GENERATED_PASSWORD_LENGTH);
      expect(pw.length).toBeGreaterThanOrEqual(PASSWORD_MIN_LENGTH);
      expect(pw.toLowerCase()).not.toBe("admin@example.com");
      expect(pw).not.toMatch(/[0Oo1lI]/);
      expect([...pw].some((c) => PASSWORD_LOWERCASE.includes(c))).toBe(true);
      expect([...pw].some((c) => PASSWORD_UPPERCASE.includes(c))).toBe(true);
      expect([...pw].some((c) => PASSWORD_DIGITS.includes(c))).toBe(true);
      expect([...pw].some((c) => PASSWORD_SYMBOLS.includes(c))).toBe(true);
    }

    // 2. Deterministic stubbing produces reproducible output
    const makeDeterministicRng = () => {
      let counter = 100;
      return (arr: Uint32Array): Uint32Array => {
        for (let i = 0; i < arr.length; i += 1) {
          counter = (counter + 7) >>> 0;
          arr[i] = counter;
        }
        return arr;
      };
    };
    const pwA = generateSecurePassword({ getRandomValues: makeDeterministicRng() });
    const pwB = generateSecurePassword({ getRandomValues: makeDeterministicRng() });
    expect(pwA).toBe(pwB);
    expect(pwA).toHaveLength(20);

    // 3. Rejection sampling discards biased top values (>= floor(2^32 / max) * max)
    const max = 3; // 2^32 % 3 === 1, so 0xffffffff is rejected
    const sequence = [0xffffffff, 0x00000002];
    let idx = 0;
    const biasedRng = (arr: Uint32Array): Uint32Array => {
      arr[0] = sequence[idx] ?? 0;
      idx += 1;
      return arr;
    };
    const sampled = uniformRandomIndex(max, biasedRng);
    expect(sampled).toBe(2);
    expect(idx).toBe(2); // First value was rejected, second accepted

    // 4. Math.random was never called
    expect(mathRandomSpy).not.toHaveBeenCalled();
    mathRandomSpy.mockRestore();
  });

  it("V33: user form validation, role normalization/suggestions, company validation, and per-section dirty tracking", () => {
    // Role normalization & validation
    expect(normalizeRoleName("  Sales_Manager ")).toBe("sales_manager");
    expect(validateRoleName("Sales_Manager")).toEqual({ ok: true, value: "sales_manager" });
    expect(validateRoleName("123bad").ok).toBe(false);
    expect(validateRoleName("bad role").ok).toBe(false);
    expect(normalizeRoleList([" Sales ", "admin", "SALES", ""])).toEqual(["admin", "sales"]);

    // Role suggestion merging always includes admin
    expect(
      mergeRoleSuggestions({
        permissionRoles: ["editor", "viewer"],
        userRoles: ["sales", "editor"],
      }),
    ).toEqual(["admin", "editor", "sales", "viewer"]);

    // Company assignment validation
    expect(validateCompanyAssignment([], null)).toEqual({
      ok: false,
      field: "companyIds",
      errorKey: "settings.users.errors.companyRequired",
    });
    expect(validateCompanyAssignment(["c-1", "c-2"], "c-3")).toEqual({
      ok: false,
      field: "defaultCompanyId",
      errorKey: "settings.users.errors.defaultCompanyRequired",
    });
    expect(validateCompanyAssignment(["c-1", "c-2"], "c-2")).toEqual({ ok: true });

    // Create user form validation & payload builder
    const invalidErrors = validateCreateUserForm(
      {
        email: "not-an-email",
        displayName: "   ",
        password: "short",
        roles: ["BAD ROLE!"],
        companyIds: ["c-1"],
        defaultCompanyId: "c-9",
      },
      { requireCompany: true },
    );
    expect(invalidErrors["email"]).toBeTruthy();
    expect(invalidErrors["displayName"]).toBeTruthy();
    expect(invalidErrors["password"]).toBe("errors.WEAK_PASSWORD");
    expect(invalidErrors["roles"]).toBeTruthy();
    expect(invalidErrors["defaultCompanyId"]).toBeTruthy();

    // Password equal to email rejected
    const eqErrors = validateCreateUserForm({
      email: "longemail@example.com",
      displayName: "Long Email",
      password: "longemail@example.com",
      roles: ["reader"],
      companyIds: ["c-1"],
      defaultCompanyId: "c-1",
    });
    expect(eqErrors["password"]).toBe("errors.WEAK_PASSWORD");

    const validPayload = buildCreateUserPayload({
      email: "  New.User@Example.COM ",
      displayName: "  New User  ",
      password: "StrongPassword123!",
      roles: ["Sales", "reader", "sales"],
      companyIds: ["c-1", "c-2"],
      defaultCompanyId: "c-2",
    });
    expect(validPayload).toEqual({
      email: "new.user@example.com",
      displayName: "New User",
      password: "StrongPassword123!",
      roles: ["reader", "sales"],
      companyIds: ["c-1", "c-2"],
      defaultCompanyId: "c-2",
    });

    // Per-section dirty detection
    const user = makeUser();
    expect(isProfileSectionDirty(user, { displayName: "  Alice Admin  " })).toBe(false);
    expect(isProfileSectionDirty(user, { displayName: "Alice Two" })).toBe(true);
    expect(buildProfilePatch({ displayName: " Alice Two " })).toEqual({
      displayName: "Alice Two",
    });

    expect(isStatusSectionDirty(user, true)).toBe(false);
    expect(isStatusSectionDirty(user, false)).toBe(true);

    expect(isRolesSectionDirty(user, ["sales", "admin"])).toBe(false);
    expect(isRolesSectionDirty(user, ["admin"])).toBe(true);

    expect(isCompaniesSectionDirty(user, ["c-2", "c-1"], "c-1")).toBe(false);
    expect(isCompaniesSectionDirty(user, ["c-2", "c-1"], "c-2")).toBe(true);
    expect(isCompaniesSectionDirty(user, ["c-1"], "c-1")).toBe(true);
  });

  it("V34: admin error mapper maps every admin error code to fields/banners and W07 i18n coverage stays complete", () => {
    expect(mapAdminError(new ApiError(409, "EMAIL_TAKEN", "dup"), t)).toEqual({
      banner: null,
      fieldErrors: { email: t("errors.EMAIL_TAKEN") },
    });
    expect(mapAdminError(new ApiError(400, "WEAK_PASSWORD", "weak"), t)).toEqual({
      banner: null,
      fieldErrors: { password: t("errors.WEAK_PASSWORD") },
    });
    expect(mapAdminError(new ApiError(409, "COMPANY_CODE_TAKEN", "dup"), t)).toEqual({
      banner: null,
      fieldErrors: { code: t("errors.COMPANY_CODE_TAKEN") },
    });
    expect(mapAdminError(new ApiError(409, "LAST_ADMIN", "last"), t)).toEqual({
      banner: t("errors.LAST_ADMIN"),
      fieldErrors: {},
    });
    expect(mapAdminError(new ApiError(409, "LAST_COMPANY", "last"), t)).toEqual({
      banner: t("errors.LAST_COMPANY"),
      fieldErrors: {},
    });
    expect(mapAdminError(new ApiError(404, "USER_NOT_FOUND", "missing"), t)).toEqual({
      banner: t("errors.USER_NOT_FOUND"),
      fieldErrors: {},
    });
    expect(mapAdminError(new ApiError(404, "COMPANY_NOT_FOUND", "missing"), t)).toEqual({
      banner: t("errors.COMPANY_NOT_FOUND"),
      fieldErrors: {},
    });

    const validationMapped = mapAdminError(
      new ApiError(400, "VALIDATION_FAILED", "bad", [
        { field: "email", code: "INVALID_EMAIL", message: "Invalid email" },
        { field: "limit", code: "INVALID_LIMIT", message: "Limit out of range" },
      ]),
      t,
    );
    expect(validationMapped).toEqual({
      banner: null,
      fieldErrors: { email: "Invalid email", limit: "Limit out of range" },
    });

    // W07 guarantee: every ERROR_CODES key resolves in en.json
    for (const code of ERROR_CODES) {
      expect(i18n.exists(`errors.${code}`)).toBe(true);
    }
  });

  it("V35: users list URL state codec round-trips valid state and falls back cleanly on invalid params", () => {
    // Defaults omit all params
    const defaultParsed = parseUsersListState(new URLSearchParams(""));
    expect(defaultParsed).toEqual({
      state: { q: "", active: "all", page: 1, size: DEFAULT_USERS_PAGE_SIZE },
      hadInvalidParams: false,
    });
    expect(serializeUsersListState(defaultParsed.state).toString()).toBe("");

    // Non-default round-trip
    const customState = { q: "alice", active: "inactive" as const, page: 3, size: 25 as const };
    const serialized = serializeUsersListState(customState);
    expect(serialized.toString()).toBe("q=alice&active=inactive&page=3&size=25");
    expect(parseUsersListState(serialized)).toEqual({
      state: customState,
      hadInvalidParams: false,
    });

    // API query translation
    expect(usersListStateToApiQuery(customState)).toEqual({
      q: "alice",
      isActive: false,
      limit: 25,
      offset: 50,
      withTotal: true,
    });
    expect(usersListStateToApiQuery({ q: "  ", active: "active", page: 1, size: 100 })).toEqual({
      isActive: true,
      limit: 100,
      offset: 0,
      withTotal: true,
    });

    // Invalid params fall back to defaults and flag notice
    const invalidParsed = parseUsersListState(new URLSearchParams("active=bogus&page=0&size=999"));
    expect(invalidParsed).toEqual({
      state: { q: "", active: "all", page: 1, size: DEFAULT_USERS_PAGE_SIZE },
      hadInvalidParams: true,
    });
  });

  it("V36: self-protection detects self-deactivate and self-remove-admin without affecting edits to others", () => {
    expect(
      evaluateSelfAction({
        currentUserId: "u-1",
        targetUserId: "u-1",
        currentRoles: ["admin"],
        currentIsActive: true,
        nextIsActive: false,
      }),
    ).toBe("self_deactivate");
    expect(getSelfActionRedirect("self_deactivate")).toBe("/login");

    expect(
      evaluateSelfAction({
        currentUserId: "u-1",
        targetUserId: "u-1",
        currentRoles: ["admin", "sales"],
        nextRoles: ["sales"],
        currentIsActive: true,
      }),
    ).toBe("self_remove_admin");
    expect(getSelfActionRedirect("self_remove_admin")).toBe("/403");

    // Editing another user never triggers self-protection
    expect(
      evaluateSelfAction({
        currentUserId: "u-1",
        targetUserId: "u-2",
        currentRoles: ["admin"],
        nextRoles: ["reader"],
        currentIsActive: true,
        nextIsActive: false,
      }),
    ).toBe("none");

    // Keeping admin role and active status on self is safe
    expect(
      evaluateSelfAction({
        currentUserId: "u-1",
        targetUserId: "u-1",
        currentRoles: ["admin"],
        nextRoles: ["admin", "sales"],
        currentIsActive: true,
        nextIsActive: true,
      }),
    ).toBe("none");
    expect(getSelfActionRedirect("none")).toBeNull();
  });
});
