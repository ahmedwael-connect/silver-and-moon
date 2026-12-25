import { z } from "zod";
import { CurrencyCodeSchema } from "./currencies.js";
import { IsoDateOnlySchema } from "./ledger.js";

export const COMPANY_CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{0,19}$/;

export const CompanyCodeSchema = z
  .string()
  .trim()
  .transform((s) => s.toUpperCase())
  .pipe(
    z
      .string()
      .regex(
        COMPANY_CODE_PATTERN,
        "Company code must start with [A-Z0-9], contain only [A-Z0-9_-], and be 1-20 characters",
      ),
  );

export const CreateCompanyInputSchema = z
  .object({
    name: z.string().trim().min(1, "Company name is required").max(100),
    code: CompanyCodeSchema,
  })
  .strict();
export type CreateCompanyInput = z.input<typeof CreateCompanyInputSchema>;
export type ParsedCreateCompanyInput = z.infer<typeof CreateCompanyInputSchema>;

export const UpdateCompanyInputSchema = z
  .object({
    name: z.string().trim().min(1, "Company name is required").max(100).optional(),
    isActive: z.boolean().optional(),
    baseCurrencyCode: CurrencyCodeSchema.optional(),
    fiscalLockDate: IsoDateOnlySchema.nullable().optional(),
  })
  .strict()
  .refine(
    (v) =>
      v.name !== undefined ||
      v.isActive !== undefined ||
      v.baseCurrencyCode !== undefined ||
      v.fiscalLockDate !== undefined,
    {
      message:
        "At least one of name, isActive, baseCurrencyCode, or fiscalLockDate must be provided",
    },
  );
export type UpdateCompanyInput = z.infer<typeof UpdateCompanyInputSchema>;

export const SetUserCompaniesInputSchema = z
  .object({
    companyIds: z.array(z.string().uuid("Invalid company ID")),
    defaultCompanyId: z.string().uuid("Invalid defaultCompanyId").optional(),
  })
  .strict();
export type SetUserCompaniesInput = z.infer<typeof SetUserCompaniesInputSchema>;

export interface CompanyDto {
  id: string;
  name: string;
  code: string;
  isActive: boolean;
  baseCurrencyCode?: string;
  fiscalLockDate?: string | null;
  createdAt: string;
  memberCount?: number;
}

export interface UserCompanyMembershipDto {
  id: string;
  code: string;
  name: string;
  isDefault: boolean;
}

export const M36_ERROR_CODES = [
  "COMPANY_FORBIDDEN",
  "COMPANY_INACTIVE",
  "NO_COMPANY_ACCESS",
  "INVALID_COMPANY_ID",
  "COMPANY_NOT_FOUND",
  "COMPANY_CODE_TAKEN",
  "LAST_COMPANY",
  "SCOPE_IMMUTABLE",
  "SHARED_REFERENCES_COMPANY_MODEL",
  "SERVER_BUSY",
] as const;

export type M36ErrorCode = (typeof M36_ERROR_CODES)[number];
