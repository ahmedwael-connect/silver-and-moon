import type { PlanBlockedCode } from "@erp/shared";

export type RemedyKind =
  | "backfill"
  | "duplicates"
  | "invalid_values"
  | "overflow"
  | "relation_has_values"
  | "model_referenced"
  | "unsupported_conversion"
  | "scope_immutable"
  | "shared_references_company"
  | "other";

export interface RemedyDescriptor {
  kind: RemedyKind;
  titleKey: string;
  guidanceKey: string;
  showSamples: boolean;
}

export const BLOCKED_REMEDIES: Record<PlanBlockedCode, RemedyDescriptor> = {
  REQUIRED_NEEDS_BACKFILL: {
    kind: "backfill",
    titleKey: "builder.remedies.backfillTitle",
    guidanceKey: "builder.remedies.backfillRequiredGuidance",
    showSamples: false,
  },
  NULLS_EXIST: {
    kind: "backfill",
    titleKey: "builder.remedies.backfillTitle",
    guidanceKey: "builder.remedies.backfillNullsGuidance",
    showSamples: true,
  },
  DUPLICATES_EXIST: {
    kind: "duplicates",
    titleKey: "builder.remedies.duplicatesTitle",
    guidanceKey: "builder.remedies.duplicatesGuidance",
    showSamples: true,
  },
  INVALID_VALUES: {
    kind: "invalid_values",
    titleKey: "builder.remedies.invalidValuesTitle",
    guidanceKey: "builder.remedies.invalidValuesGuidance",
    showSamples: true,
  },
  OVERFLOW: {
    kind: "overflow",
    titleKey: "builder.remedies.overflowTitle",
    guidanceKey: "builder.remedies.overflowGuidance",
    showSamples: true,
  },
  RELATION_HAS_VALUES: {
    kind: "relation_has_values",
    titleKey: "builder.remedies.relationHasValuesTitle",
    guidanceKey: "builder.remedies.relationHasValuesGuidance",
    showSamples: true,
  },
  MODEL_REFERENCED: {
    kind: "model_referenced",
    titleKey: "builder.remedies.modelReferencedTitle",
    guidanceKey: "builder.remedies.modelReferencedGuidance",
    showSamples: false,
  },
  UNSUPPORTED_CONVERSION: {
    kind: "unsupported_conversion",
    titleKey: "builder.remedies.unsupportedConversionTitle",
    guidanceKey: "builder.remedies.unsupportedConversionGuidance",
    showSamples: false,
  },
  SCOPE_IMMUTABLE: {
    kind: "scope_immutable",
    titleKey: "builder.remedies.scopeImmutableTitle",
    guidanceKey: "builder.remedies.scopeImmutableGuidance",
    showSamples: false,
  },
  SHARED_REFERENCES_COMPANY_MODEL: {
    kind: "shared_references_company",
    titleKey: "builder.remedies.sharedRefsCompanyTitle",
    guidanceKey: "builder.remedies.sharedRefsCompanyGuidance",
    showSamples: false,
  },
  OTHER: {
    kind: "other",
    titleKey: "builder.remedies.otherTitle",
    guidanceKey: "builder.remedies.otherGuidance",
    showSamples: true,
  },
};
