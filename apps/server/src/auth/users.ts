import {
  type AdminPageMeta,
  type AdminUserCompany,
  type AdminUserDto,
  RoleNameSchema,
} from "@erp/shared";
import { sql } from "kysely";
import { z } from "zod";
import type { DbClient } from "../db/client.js";
import { escapeLikePattern, parseAdminUsersQuery } from "./admin-query.js";
import { isValidUuid } from "./companies.js";
import { AuthError } from "./errors.js";
import { DEFAULT_SCRYPT_N, passwordCrypto, validatePasswordPolicy } from "./password.js";

export const CreateUserInputSchema = z.object({
  email: z.string().trim().email("Valid email is required").max(320),
  displayName: z.string().trim().min(1, "Display name is required").max(120),
  password: z.string(),
  roles: z.array(RoleNameSchema).default([]),
  companyIds: z.array(z.string().uuid("Invalid company ID")).optional(),
  defaultCompanyId: z.string().uuid("Invalid defaultCompanyId").optional(),
});
export type CreateUserInput = z.input<typeof CreateUserInputSchema>;

export const UpdateUserInputSchema = z
  .object({
    displayName: z.string().trim().min(1).max(120).optional(),
    isActive: z.boolean().optional(),
    roles: z.array(RoleNameSchema).optional(),
  })
  .refine(
    (v) => v.displayName !== undefined || v.isActive !== undefined || v.roles !== undefined,
    "At least one field must be provided",
  );
export type UpdateUserInput = z.infer<typeof UpdateUserInputSchema>;

export interface UserDto {
  id: string;
  email: string;
  displayName: string;
  isActive: boolean;
  roles: string[];
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

function isPgUniqueViolation(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === "23505"
  );
}

function toUserDto(
  row: {
    id: string;
    email: string;
    display_name: string;
    is_active: boolean;
    created_at: Date;
    updated_at: Date;
    last_login_at: Date | null;
  },
  roles: string[],
): UserDto {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    isActive: row.is_active,
    roles: [...roles].sort(),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    lastLoginAt: row.last_login_at ? row.last_login_at.toISOString() : null,
  };
}

export class UserService {
  constructor(
    private readonly db: DbClient,
    private readonly scryptN: number = DEFAULT_SCRYPT_N,
  ) {}

  async createUser(rawInput: CreateUserInput): Promise<UserDto> {
    const input = CreateUserInputSchema.parse(rawInput);
    const email = input.email.toLowerCase();
    validatePasswordPolicy(input.password, email);

    const passwordHash = await passwordCrypto.hashPassword(input.password, this.scryptN);
    const uniqueRoles = Array.from(new Set(input.roles));
    const uniqueCompanyIds =
      input.companyIds !== undefined ? Array.from(new Set(input.companyIds)) : undefined;

    if (
      input.defaultCompanyId !== undefined &&
      (uniqueCompanyIds === undefined || !uniqueCompanyIds.includes(input.defaultCompanyId))
    ) {
      throw new AuthError("INVALID_INPUT", "defaultCompanyId must be included in companyIds");
    }

    try {
      return await this.db.transaction().execute(async (trx) => {
        const user = await trx
          .insertInto("_sys_users")
          .values({
            email,
            display_name: input.displayName,
            password_hash: passwordHash,
            is_active: true,
          })
          .returning([
            "id",
            "email",
            "display_name",
            "is_active",
            "created_at",
            "updated_at",
            "last_login_at",
          ])
          .executeTakeFirstOrThrow();

        if (uniqueRoles.length > 0) {
          await trx
            .insertInto("_sys_user_roles")
            .values(uniqueRoles.map((role) => ({ user_id: user.id, role })))
            .execute();
        }

        if (uniqueCompanyIds === undefined) {
          const oldestActive = await trx
            .selectFrom("_sys_companies")
            .select("id")
            .where("is_active", "=", true)
            .orderBy("created_at", "asc")
            .orderBy("id", "asc")
            .limit(1)
            .executeTakeFirst();

          if (oldestActive) {
            await trx
              .insertInto("_sys_user_companies")
              .values({
                user_id: user.id,
                company_id: oldestActive.id,
                is_default: true,
              })
              .execute();
          }
        } else if (uniqueCompanyIds.length > 0) {
          const companies = await trx
            .selectFrom("_sys_companies")
            .select(["id", "name"])
            .where("id", "in", uniqueCompanyIds)
            .orderBy("name", "asc")
            .orderBy("id", "asc")
            .execute();

          if (companies.length !== uniqueCompanyIds.length) {
            throw new AuthError("COMPANY_NOT_FOUND", "One or more companies were not found");
          }

          const effectiveDefaultId = input.defaultCompanyId ?? companies[0]?.id;
          await trx
            .insertInto("_sys_user_companies")
            .values(
              uniqueCompanyIds.map((companyId) => ({
                user_id: user.id,
                company_id: companyId,
                is_default: companyId === effectiveDefaultId,
              })),
            )
            .execute();
        }

        return toUserDto(user, uniqueRoles);
      });
    } catch (err) {
      if (isPgUniqueViolation(err)) {
        throw new AuthError("EMAIL_TAKEN", `Email "${email}" is already registered`);
      }
      throw err;
    }
  }

  async listUsers(): Promise<UserDto[]> {
    const users = await this.db
      .selectFrom("_sys_users")
      .select([
        "id",
        "email",
        "display_name",
        "is_active",
        "created_at",
        "updated_at",
        "last_login_at",
      ])
      .orderBy("created_at", "asc")
      .execute();

    if (users.length === 0) {
      return [];
    }

    const roleRows = await this.db
      .selectFrom("_sys_user_roles")
      .select(["user_id", "role"])
      .execute();

    const rolesByUser = new Map<string, string[]>();
    for (const r of roleRows) {
      const list = rolesByUser.get(r.user_id) ?? [];
      list.push(r.role);
      rolesByUser.set(r.user_id, list);
    }

    return users.map((u) => toUserDto(u, rolesByUser.get(u.id) ?? []));
  }

  async getUserById(userId: string): Promise<UserDto | null> {
    const user = await this.db
      .selectFrom("_sys_users")
      .select([
        "id",
        "email",
        "display_name",
        "is_active",
        "created_at",
        "updated_at",
        "last_login_at",
      ])
      .where("id", "=", userId)
      .executeTakeFirst();

    if (!user) {
      return null;
    }

    const roleRows = await this.db
      .selectFrom("_sys_user_roles")
      .select("role")
      .where("user_id", "=", userId)
      .execute();

    return toUserDto(
      user,
      roleRows.map((r) => r.role),
    );
  }

  async listAdminUsers(rawQuery: unknown): Promise<{ data: AdminUserDto[]; page: AdminPageMeta }> {
    const query = parseAdminUsersQuery(rawQuery);
    const likePattern = query.q !== undefined ? `%${escapeLikePattern(query.q)}%` : null;

    let baseQuery = this.db
      .selectFrom("_sys_users")
      .select([
        "id",
        "email",
        "display_name",
        "is_active",
        "created_at",
        "last_login_at",
        sql<number>`count(*) over()::int`.as("total_count"),
      ]);

    if (query.isActive !== undefined) {
      baseQuery = baseQuery.where("is_active", "=", query.isActive);
    }
    if (likePattern !== null) {
      baseQuery = baseQuery.where((eb) =>
        eb.or([
          sql<boolean>`email ILIKE ${likePattern} ESCAPE '\\'`,
          sql<boolean>`display_name ILIKE ${likePattern} ESCAPE '\\'`,
        ]),
      );
    }

    const rows = await baseQuery
      .orderBy(sql`lower(display_name)`, "asc")
      .orderBy("id", "asc")
      .limit(query.limit + 1)
      .offset(query.offset)
      .execute();

    const hasMore = rows.length > query.limit;
    const pageRows = hasMore ? rows.slice(0, query.limit) : rows;

    let total: number | undefined;
    if (query.withTotal) {
      if (rows.length > 0) {
        total = Number(rows[0]?.total_count ?? 0);
      } else if (query.offset > 0) {
        let countQuery = this.db
          .selectFrom("_sys_users")
          .select(sql<number>`count(*)::int`.as("cnt"));
        if (query.isActive !== undefined) {
          countQuery = countQuery.where("is_active", "=", query.isActive);
        }
        if (likePattern !== null) {
          countQuery = countQuery.where((eb) =>
            eb.or([
              sql<boolean>`email ILIKE ${likePattern} ESCAPE '\\'`,
              sql<boolean>`display_name ILIKE ${likePattern} ESCAPE '\\'`,
            ]),
          );
        }
        const countRow = await countQuery.executeTakeFirst();
        total = Number(countRow?.cnt ?? 0);
      } else {
        total = 0;
      }
    }

    if (pageRows.length === 0) {
      return {
        data: [],
        page: {
          limit: query.limit,
          offset: query.offset,
          hasMore: false,
          ...(total !== undefined ? { total } : {}),
        },
      };
    }

    const userIds = pageRows.map((r) => r.id);
    const [roleRows, companyRows] = await Promise.all([
      this.db
        .selectFrom("_sys_user_roles")
        .select(["user_id", "role"])
        .where("user_id", "in", userIds)
        .execute(),
      this.db
        .selectFrom("_sys_user_companies as uc")
        .innerJoin("_sys_companies as c", "c.id", "uc.company_id")
        .select(["uc.user_id", "c.id", "c.code", "c.name", "uc.is_default"])
        .where("uc.user_id", "in", userIds)
        .orderBy(sql`lower(c.name)`, "asc")
        .orderBy("c.id", "asc")
        .execute(),
    ]);

    const rolesByUser = new Map<string, string[]>();
    for (const r of roleRows) {
      const list = rolesByUser.get(r.user_id) ?? [];
      list.push(r.role);
      rolesByUser.set(r.user_id, list);
    }

    const companiesByUser = new Map<string, AdminUserCompany[]>();
    for (const c of companyRows) {
      const list = companiesByUser.get(c.user_id) ?? [];
      list.push({
        id: c.id,
        code: c.code,
        name: c.name,
        isDefault: c.is_default,
      });
      companiesByUser.set(c.user_id, list);
    }

    const data: AdminUserDto[] = pageRows.map((u) => ({
      id: u.id,
      email: u.email,
      displayName: u.display_name,
      isActive: u.is_active,
      roles: [...(rolesByUser.get(u.id) ?? [])].sort(),
      companies: companiesByUser.get(u.id) ?? [],
      lastLoginAt: u.last_login_at ? u.last_login_at.toISOString() : null,
      createdAt: u.created_at.toISOString(),
    }));

    return {
      data,
      page: {
        limit: query.limit,
        offset: query.offset,
        hasMore,
        ...(total !== undefined ? { total } : {}),
      },
    };
  }

  async getAdminUserById(userId: string): Promise<AdminUserDto> {
    if (!isValidUuid(userId)) {
      throw new AuthError("USER_NOT_FOUND", `User "${userId}" not found`);
    }

    const user = await this.db
      .selectFrom("_sys_users")
      .select(["id", "email", "display_name", "is_active", "created_at", "last_login_at"])
      .where("id", "=", userId)
      .executeTakeFirst();

    if (!user) {
      throw new AuthError("USER_NOT_FOUND", `User "${userId}" not found`);
    }

    const [roleRows, companyRows] = await Promise.all([
      this.db.selectFrom("_sys_user_roles").select("role").where("user_id", "=", userId).execute(),
      this.db
        .selectFrom("_sys_user_companies as uc")
        .innerJoin("_sys_companies as c", "c.id", "uc.company_id")
        .select(["c.id", "c.code", "c.name", "uc.is_default"])
        .where("uc.user_id", "=", userId)
        .orderBy(sql`lower(c.name)`, "asc")
        .orderBy("c.id", "asc")
        .execute(),
    ]);

    return {
      id: user.id,
      email: user.email,
      displayName: user.display_name,
      isActive: user.is_active,
      roles: roleRows.map((r) => r.role).sort(),
      companies: companyRows.map((c) => ({
        id: c.id,
        code: c.code,
        name: c.name,
        isDefault: c.is_default,
      })),
      lastLoginAt: user.last_login_at ? user.last_login_at.toISOString() : null,
      createdAt: user.created_at.toISOString(),
    };
  }

  async updateUser(userId: string, rawInput: UpdateUserInput): Promise<UserDto> {
    if (!isValidUuid(userId)) {
      throw new AuthError("USER_NOT_FOUND", `User "${userId}" not found`);
    }
    const input = UpdateUserInputSchema.parse(rawInput);

    return this.db.transaction().execute(async (trx) => {
      const existing = await trx
        .selectFrom("_sys_users")
        .select([
          "id",
          "email",
          "display_name",
          "is_active",
          "created_at",
          "updated_at",
          "last_login_at",
        ])
        .where("id", "=", userId)
        .forUpdate()
        .executeTakeFirst();

      if (!existing) {
        throw new AuthError("USER_NOT_FOUND", `User "${userId}" not found`);
      }

      const currentRoleRows = await trx
        .selectFrom("_sys_user_roles")
        .select("role")
        .where("user_id", "=", userId)
        .execute();
      const currentRoles = currentRoleRows.map((r) => r.role);

      const nextActive = input.isActive ?? existing.is_active;
      const nextRoles = input.roles !== undefined ? Array.from(new Set(input.roles)) : currentRoles;

      const wasActiveAdmin = existing.is_active && currentRoles.includes("admin");
      const willBeActiveAdmin = nextActive && nextRoles.includes("admin");

      if (wasActiveAdmin && !willBeActiveAdmin) {
        const otherAdmins = await sql<{ id: string }>`
          SELECT u.id
          FROM _sys_users u
          INNER JOIN _sys_user_roles r ON r.user_id = u.id
          WHERE u.is_active = true AND r.role = 'admin' AND u.id <> ${userId}::uuid
          FOR UPDATE OF u
        `.execute(trx);

        if (otherAdmins.rows.length === 0) {
          throw new AuthError(
            "LAST_ADMIN",
            "Cannot deactivate or remove admin role from the last active admin",
          );
        }
      }

      const updated = await trx
        .updateTable("_sys_users")
        .set({
          ...(input.displayName !== undefined ? { display_name: input.displayName } : {}),
          ...(input.isActive !== undefined ? { is_active: input.isActive } : {}),
          updated_at: new Date(),
        })
        .where("id", "=", userId)
        .returning([
          "id",
          "email",
          "display_name",
          "is_active",
          "created_at",
          "updated_at",
          "last_login_at",
        ])
        .executeTakeFirstOrThrow();

      if (input.roles !== undefined) {
        await trx.deleteFrom("_sys_user_roles").where("user_id", "=", userId).execute();
        if (nextRoles.length > 0) {
          await trx
            .insertInto("_sys_user_roles")
            .values(nextRoles.map((role) => ({ user_id: userId, role })))
            .execute();
        }
      }

      if (!nextActive) {
        await trx.deleteFrom("_sys_sessions").where("user_id", "=", userId).execute();
      }

      return toUserDto(updated, nextRoles);
    });
  }

  async resetPassword(userId: string, newPassword: string): Promise<void> {
    if (!isValidUuid(userId)) {
      throw new AuthError("USER_NOT_FOUND", `User "${userId}" not found`);
    }
    const user = await this.db
      .selectFrom("_sys_users")
      .select(["id", "email"])
      .where("id", "=", userId)
      .executeTakeFirst();

    if (!user) {
      throw new AuthError("USER_NOT_FOUND", `User "${userId}" not found`);
    }

    validatePasswordPolicy(newPassword, user.email);
    const newHash = await passwordCrypto.hashPassword(newPassword, this.scryptN);

    await this.db.transaction().execute(async (trx) => {
      await trx
        .updateTable("_sys_users")
        .set({ password_hash: newHash, updated_at: new Date() })
        .where("id", "=", userId)
        .execute();

      await trx.deleteFrom("_sys_sessions").where("user_id", "=", userId).execute();
    });
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
    keepTokenHash?: string,
  ): Promise<void> {
    const user = await this.db
      .selectFrom("_sys_users")
      .select(["id", "email", "password_hash"])
      .where("id", "=", userId)
      .executeTakeFirst();

    if (!user) {
      throw new AuthError("USER_NOT_FOUND", `User "${userId}" not found`);
    }

    const ok = await passwordCrypto.verifyPassword(currentPassword, user.password_hash);
    if (!ok) {
      throw new AuthError("INVALID_CREDENTIALS", "Invalid credentials");
    }

    validatePasswordPolicy(newPassword, user.email);
    const newHash = await passwordCrypto.hashPassword(newPassword, this.scryptN);

    await this.db.transaction().execute(async (trx) => {
      await trx
        .updateTable("_sys_users")
        .set({ password_hash: newHash, updated_at: new Date() })
        .where("id", "=", userId)
        .execute();

      let delQuery = trx.deleteFrom("_sys_sessions").where("user_id", "=", userId);
      if (keepTokenHash !== undefined) {
        delQuery = delQuery.where("token_hash", "!=", keepTokenHash);
      }
      await delQuery.execute();
    });
  }
}
