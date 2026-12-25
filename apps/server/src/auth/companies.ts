import {
  type AdminCompanyDto,
  type AdminPageMeta,
  type CompanyDto,
  type CompanyMemberDto,
  CreateCompanyInputSchema,
  SetUserCompaniesInputSchema,
  UpdateCompanyInputSchema,
  type UserCompanyMembershipDto,
} from "@erp/shared";
import { sql } from "kysely";
import type { DbClient } from "../db/client.js";
import { parseAdminPagingQuery } from "./admin-query.js";
import { AuthError } from "./errors.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isPgUniqueViolation(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === "23505"
  );
}

function formatDateOnly(value: string | Date | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    const year = String(value.getFullYear()).padStart(4, "0");
    const month = String(value.getMonth() + 1).padStart(2, "0");
    const day = String(value.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }
  return value.slice(0, 10);
}

function toCompanyDto(row: {
  id: string;
  name: string;
  code: string;
  is_active: boolean;
  base_currency_code: string;
  fiscal_lock_date: string | Date | null;
  created_at: Date;
}): CompanyDto {
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    isActive: row.is_active,
    baseCurrencyCode: row.base_currency_code,
    fiscalLockDate: formatDateOnly(row.fiscal_lock_date),
    createdAt: row.created_at.toISOString(),
  };
}

export function isValidUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

export class CompanyService {
  constructor(private readonly db: DbClient) {}

  async listCompanies(): Promise<AdminCompanyDto[]> {
    const rows = await this.db
      .selectFrom("_sys_companies as c")
      .leftJoin("_sys_user_companies as uc", "uc.company_id", "c.id")
      .select([
        "c.id",
        "c.name",
        "c.code",
        "c.is_active",
        "c.base_currency_code",
        "c.fiscal_lock_date",
        "c.created_at",
        sql<number>`count(uc.user_id)::int`.as("member_count"),
      ])
      .groupBy([
        "c.id",
        "c.name",
        "c.code",
        "c.is_active",
        "c.base_currency_code",
        "c.fiscal_lock_date",
        "c.created_at",
      ])
      .orderBy("c.created_at", "asc")
      .orderBy("c.id", "asc")
      .execute();

    return rows.map((row) => ({
      ...toCompanyDto(row),
      memberCount: Number(row.member_count ?? 0),
    }));
  }

  async listCompanyMembers(
    companyId: string,
    rawQuery: unknown,
  ): Promise<{ data: CompanyMemberDto[]; page: AdminPageMeta }> {
    const query = parseAdminPagingQuery(rawQuery);

    if (!isValidUuid(companyId)) {
      throw new AuthError("COMPANY_NOT_FOUND", "Company not found");
    }

    const company = await this.db
      .selectFrom("_sys_companies")
      .select("id")
      .where("id", "=", companyId)
      .executeTakeFirst();

    if (!company) {
      throw new AuthError("COMPANY_NOT_FOUND", "Company not found");
    }

    const rows = await this.db
      .selectFrom("_sys_user_companies as uc")
      .innerJoin("_sys_users as u", "u.id", "uc.user_id")
      .select([
        "u.id as user_id",
        "u.email",
        "u.display_name",
        "uc.is_default",
        "u.is_active",
        sql<number>`count(*) over()::int`.as("total_count"),
      ])
      .where("uc.company_id", "=", companyId)
      .orderBy(sql`lower(u.display_name)`, "asc")
      .orderBy("u.id", "asc")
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
        const countRow = await this.db
          .selectFrom("_sys_user_companies")
          .select(sql<number>`count(*)::int`.as("cnt"))
          .where("company_id", "=", companyId)
          .executeTakeFirst();
        total = Number(countRow?.cnt ?? 0);
      } else {
        total = 0;
      }
    }

    const data: CompanyMemberDto[] = pageRows.map((row) => ({
      userId: row.user_id,
      email: row.email,
      displayName: row.display_name,
      isDefault: row.is_default,
      isActive: row.is_active,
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

  async createCompany(rawInput: unknown): Promise<CompanyDto> {
    const input = CreateCompanyInputSchema.parse(rawInput);

    try {
      const created = await this.db
        .insertInto("_sys_companies")
        .values({
          name: input.name,
          code: input.code,
          is_active: true,
        })
        .returning([
          "id",
          "name",
          "code",
          "is_active",
          "base_currency_code",
          "fiscal_lock_date",
          "created_at",
        ])
        .executeTakeFirstOrThrow();

      return toCompanyDto(created);
    } catch (err) {
      if (isPgUniqueViolation(err)) {
        throw new AuthError("COMPANY_CODE_TAKEN", `Company code "${input.code}" is already taken`);
      }
      throw err;
    }
  }

  async updateCompany(id: string, rawInput: unknown): Promise<CompanyDto> {
    if (!isValidUuid(id)) {
      throw new AuthError("INVALID_COMPANY_ID", `Invalid company ID "${id}"`);
    }
    const input = UpdateCompanyInputSchema.parse(rawInput);

    return this.db.transaction().execute(async (trx) => {
      const existing = await trx
        .selectFrom("_sys_companies")
        .select([
          "id",
          "name",
          "code",
          "is_active",
          "base_currency_code",
          "fiscal_lock_date",
          "created_at",
        ])
        .where("id", "=", id)
        .forUpdate()
        .executeTakeFirst();

      if (!existing) {
        throw new AuthError("COMPANY_NOT_FOUND", "Company not found");
      }

      if (input.isActive === false && existing.is_active) {
        const otherActive = await trx
          .selectFrom("_sys_companies")
          .select("id")
          .where("is_active", "=", true)
          .where("id", "<>", id)
          .execute();

        if (otherActive.length === 0) {
          throw new AuthError(
            "LAST_COMPANY",
            "Cannot deactivate the last remaining active company",
          );
        }
      }

      if (input.baseCurrencyCode !== undefined) {
        const currency = await trx
          .selectFrom("_sys_currencies")
          .select(["code", "is_active"])
          .where("code", "=", input.baseCurrencyCode)
          .executeTakeFirst();

        if (!currency) {
          throw new AuthError(
            "INVALID_INPUT",
            `Currency "${input.baseCurrencyCode}" does not exist`,
          );
        }
        if (!currency.is_active) {
          throw new AuthError("INVALID_INPUT", `Currency "${input.baseCurrencyCode}" is inactive`);
        }
      }

      const updated = await trx
        .updateTable("_sys_companies")
        .set({
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.isActive !== undefined ? { is_active: input.isActive } : {}),
          ...(input.baseCurrencyCode !== undefined
            ? { base_currency_code: input.baseCurrencyCode }
            : {}),
          ...(input.fiscalLockDate !== undefined ? { fiscal_lock_date: input.fiscalLockDate } : {}),
        })
        .where("id", "=", id)
        .returning([
          "id",
          "name",
          "code",
          "is_active",
          "base_currency_code",
          "fiscal_lock_date",
          "created_at",
        ])
        .executeTakeFirstOrThrow();

      return toCompanyDto(updated);
    });
  }

  async listUserCompanies(userId: string): Promise<UserCompanyMembershipDto[]> {
    const rows = await this.db
      .selectFrom("_sys_user_companies as uc")
      .innerJoin("_sys_companies as c", "c.id", "uc.company_id")
      .select(["c.id", "c.code", "c.name", "uc.is_default"])
      .where("uc.user_id", "=", userId)
      .orderBy("c.name", "asc")
      .orderBy("c.id", "asc")
      .execute();

    return rows.map((row) => ({
      id: row.id,
      code: row.code,
      name: row.name,
      isDefault: row.is_default,
    }));
  }

  async setUserCompanies(userId: string, rawInput: unknown): Promise<UserCompanyMembershipDto[]> {
    if (!isValidUuid(userId)) {
      throw new AuthError("USER_NOT_FOUND", "User not found");
    }

    const input = SetUserCompaniesInputSchema.parse(rawInput);
    const uniqueCompanyIds = Array.from(new Set(input.companyIds));

    if (
      input.defaultCompanyId !== undefined &&
      !uniqueCompanyIds.includes(input.defaultCompanyId)
    ) {
      throw new AuthError("INVALID_INPUT", "defaultCompanyId must be included in companyIds");
    }

    await this.db.transaction().execute(async (trx) => {
      const user = await trx
        .selectFrom("_sys_users")
        .select("id")
        .where("id", "=", userId)
        .forUpdate()
        .executeTakeFirst();

      if (!user) {
        throw new AuthError("USER_NOT_FOUND", "User not found");
      }

      if (uniqueCompanyIds.length === 0) {
        await trx.deleteFrom("_sys_user_companies").where("user_id", "=", userId).execute();
        return;
      }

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

      let effectiveDefaultId = input.defaultCompanyId;
      if (!effectiveDefaultId) {
        const currentDefault = await trx
          .selectFrom("_sys_user_companies")
          .select("company_id")
          .where("user_id", "=", userId)
          .where("is_default", "=", true)
          .executeTakeFirst();

        if (currentDefault && uniqueCompanyIds.includes(currentDefault.company_id)) {
          effectiveDefaultId = currentDefault.company_id;
        } else {
          effectiveDefaultId = companies[0]?.id;
        }
      }

      await trx.deleteFrom("_sys_user_companies").where("user_id", "=", userId).execute();

      await trx
        .insertInto("_sys_user_companies")
        .values(
          uniqueCompanyIds.map((companyId) => ({
            user_id: userId,
            company_id: companyId,
            is_default: companyId === effectiveDefaultId,
          })),
        )
        .execute();
    });

    return this.listUserCompanies(userId);
  }

  /**
   * Resolves memberships for dev users: omitted `companies` grants implicit membership
   * in all active companies with MAIN as default; explicit `companies` restricts to those codes.
   */
  async listDevUserCompanies(devCompanyCodes?: string[]): Promise<UserCompanyMembershipDto[]> {
    let query = this.db
      .selectFrom("_sys_companies")
      .select(["id", "code", "name", "created_at"])
      .where("is_active", "=", true);

    if (devCompanyCodes !== undefined) {
      const upperCodes = devCompanyCodes.map((c) => c.trim().toUpperCase());
      if (upperCodes.length === 0) {
        return [];
      }
      query = query.where("code", "in", upperCodes);
    }

    const rows = await query.orderBy("name", "asc").orderBy("id", "asc").execute();
    if (rows.length === 0) {
      return [];
    }

    const mainRow = rows.find((r) => r.code === "MAIN");
    const defaultId = mainRow ? mainRow.id : rows[0]?.id;

    return rows.map((row) => ({
      id: row.id,
      code: row.code,
      name: row.name,
      isDefault: row.id === defaultId,
    }));
  }
}
