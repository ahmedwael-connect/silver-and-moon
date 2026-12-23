import type { FastifyRequest } from "fastify";
import type { DbClient } from "../db/client.js";
import { DataError } from "./errors.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ActiveCompany {
  id: string;
  code: string;
  name: string;
}

/**
 * Resolves the active company for a single HTTP request from `X-Company-Id`
 * (or the user's default membership when omitted). Never stored in the session.
 */
export async function resolveActiveCompany(
  db: DbClient,
  request: FastifyRequest,
  companyIdOverride?: string,
): Promise<ActiveCompany | null> {
  const user = request.user;
  if (!user) {
    return null;
  }

  const rawHeader = request.headers["x-company-id"] ?? companyIdOverride;
  if (rawHeader !== undefined) {
    if (typeof rawHeader !== "string" || !UUID_PATTERN.test(rawHeader.trim())) {
      throw new DataError("INVALID_COMPANY_ID", "Invalid X-Company-Id header");
    }
    const companyId = rawHeader.trim();

    const company = await db
      .selectFrom("_sys_companies")
      .select(["id", "code", "name", "is_active"])
      .where("id", "=", companyId)
      .executeTakeFirst();

    if (!company) {
      throw new DataError("COMPANY_FORBIDDEN", "Access to the requested company is forbidden");
    }

    if (request.isDevUser) {
      if (request.devCompanyCodes !== undefined) {
        const allowedCodes = request.devCompanyCodes.map((c) => c.trim().toUpperCase());
        if (!allowedCodes.includes(company.code)) {
          throw new DataError("COMPANY_FORBIDDEN", "Access to the requested company is forbidden");
        }
      }
    } else {
      const membership = await db
        .selectFrom("_sys_user_companies")
        .select("company_id")
        .where("user_id", "=", user.id)
        .where("company_id", "=", companyId)
        .executeTakeFirst();

      if (!membership) {
        throw new DataError("COMPANY_FORBIDDEN", "Access to the requested company is forbidden");
      }
    }

    if (!company.is_active) {
      throw new DataError("COMPANY_INACTIVE", "The requested company is inactive");
    }

    return { id: company.id, code: company.code, name: company.name };
  }

  // Header absent: resolve default active company
  if (request.isDevUser) {
    let query = db
      .selectFrom("_sys_companies")
      .select(["id", "code", "name"])
      .where("is_active", "=", true);

    if (request.devCompanyCodes !== undefined) {
      const upperCodes = request.devCompanyCodes.map((c) => c.trim().toUpperCase());
      if (upperCodes.length === 0) {
        return null;
      }
      query = query.where("code", "in", upperCodes);
    }

    const rows = await query.orderBy("name", "asc").orderBy("id", "asc").execute();
    if (rows.length === 0) {
      return null;
    }
    const chosen = rows.find((r) => r.code === "MAIN") ?? rows[0];
    return chosen ? { id: chosen.id, code: chosen.code, name: chosen.name } : null;
  }

  const defaultRow = await db
    .selectFrom("_sys_user_companies as uc")
    .innerJoin("_sys_companies as c", "c.id", "uc.company_id")
    .select(["c.id", "c.code", "c.name"])
    .where("uc.user_id", "=", user.id)
    .where("uc.is_default", "=", true)
    .where("c.is_active", "=", true)
    .executeTakeFirst();

  return defaultRow ? { id: defaultRow.id, code: defaultRow.code, name: defaultRow.name } : null;
}
