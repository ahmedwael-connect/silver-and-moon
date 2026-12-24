import {
  extractSelectOptions,
  type FieldDto,
  type FieldType,
  FILTER_OPERATORS_BY_FIELD_TYPE,
  type FilterLeaf,
  type FilterNode,
  FilterNodeSchema,
  type FilterOperator,
} from "@erp/shared";
import { useQuery } from "@tanstack/react-query";
import { Code2, Plus, Trash2 } from "lucide-react";
import { type ReactElement, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fetchModelDetail } from "@/lib/api/meta";
import { queryKeys } from "@/lib/query-keys";

export interface DomainFieldOption {
  apiName: string;
  label: string;
  type: FieldType;
  config?: Record<string, unknown>;
}

export interface VisualDomainBuilderProps {
  targetModelId?: string;
  currentModelId?: string;
  fields?: readonly DomainFieldOption[];
  domain?: FilterNode | null;
  onChange: (next: FilterNode | null) => void;
  testIdPrefix?: string;
}

type Combinator = "and" | "or";

function isFilterLeaf(node: FilterNode): node is FilterLeaf {
  return "field" in node && "op" in node;
}

function extractDomainGroup(domain: FilterNode | null | undefined): {
  combinator: Combinator;
  leaves: FilterLeaf[];
  isComplex: boolean;
} {
  if (!domain) {
    return { combinator: "and", leaves: [], isComplex: false };
  }
  if (isFilterLeaf(domain)) {
    return { combinator: "and", leaves: [domain], isComplex: false };
  }
  if ("and" in domain && Array.isArray(domain.and)) {
    const leaves: FilterLeaf[] = [];
    for (const child of domain.and) {
      if (isFilterLeaf(child)) {
        leaves.push(child);
      } else {
        return { combinator: "and", leaves: [], isComplex: true };
      }
    }
    return { combinator: "and", leaves, isComplex: false };
  }
  if ("or" in domain && Array.isArray(domain.or)) {
    const leaves: FilterLeaf[] = [];
    for (const child of domain.or) {
      if (isFilterLeaf(child)) {
        leaves.push(child);
      } else {
        return { combinator: "or", leaves: [], isComplex: true };
      }
    }
    return { combinator: "or", leaves, isComplex: false };
  }
  return { combinator: "and", leaves: [], isComplex: true };
}

function buildDomainFromGroup(
  combinator: Combinator,
  leaves: readonly FilterLeaf[],
): FilterNode | null {
  if (leaves.length === 0) return null;
  if (leaves.length === 1 && leaves[0]) return leaves[0];
  return combinator === "or" ? { or: [...leaves] } : { and: [...leaves] };
}

function getOperatorsForFieldType(fieldType: FieldType | undefined): readonly FilterOperator[] {
  if (!fieldType) {
    return ["eq", "ne", "contains", "gt", "gte", "lt", "lte", "isnull"];
  }
  const ops = FILTER_OPERATORS_BY_FIELD_TYPE[fieldType];
  return ops.length > 0 ? ops : ["eq", "ne", "isnull"];
}

function parseDomainLeafValue(raw: string, fieldType: FieldType | undefined): unknown {
  if (fieldType === "boolean") {
    return raw === "true";
  }
  if (fieldType === "number") {
    const trimmed = raw.trim();
    if (trimmed === "") return "";
    const n = Number(trimmed);
    return Number.isSafeInteger(n) ? n : raw;
  }
  return raw;
}

function normalizeFieldOptions(fields: readonly FieldDto[]): DomainFieldOption[] {
  return fields
    .filter((f) => f.type !== "one_to_many" && f.type !== "many_to_many")
    .map((f) => ({
      apiName: f.apiName,
      label: f.label,
      type: f.type,
      config: f.config,
    }));
}

export function VisualDomainBuilder({
  targetModelId = "",
  currentModelId,
  fields: providedFields,
  domain,
  onChange,
  testIdPrefix = "relation-domain",
}: VisualDomainBuilderProps): ReactElement | null {
  const { t } = useTranslation();
  const [jsonMode, setJsonMode] = useState(false);
  const [jsonText, setJsonText] = useState("");
  const [jsonError, setJsonError] = useState<string | null>(null);

  const resolvedId = targetModelId === "self" ? (currentModelId ?? "") : targetModelId;

  const targetModelQuery = useQuery({
    queryKey: queryKeys.meta.model(resolvedId),
    queryFn: ({ signal }) => fetchModelDetail(resolvedId, signal),
    enabled: !providedFields && resolvedId.length > 0,
    staleTime: 10_000,
  });

  const targetFields: DomainFieldOption[] = providedFields
    ? providedFields.filter((f) => f.type !== "one_to_many" && f.type !== "many_to_many")
    : normalizeFieldOptions(targetModelQuery.data?.fields ?? []);

  const { combinator, leaves, isComplex } = extractDomainGroup(domain);

  useEffect(() => {
    if (jsonMode) {
      setJsonText(domain ? JSON.stringify(domain, null, 2) : "");
      setJsonError(null);
    }
  }, [jsonMode, domain]);

  if (!providedFields && !resolvedId) {
    return null;
  }

  const handleToggleJson = (): void => {
    if (!jsonMode) {
      setJsonText(domain ? JSON.stringify(domain, null, 2) : "");
      setJsonError(null);
      setJsonMode(true);
    } else {
      setJsonMode(false);
      setJsonError(null);
    }
  };

  const handleApplyJson = (): void => {
    const trimmed = jsonText.trim();
    if (!trimmed) {
      setJsonError(null);
      onChange(null);
      return;
    }
    try {
      const parsedRaw: unknown = JSON.parse(trimmed);
      const validated = FilterNodeSchema.safeParse(parsedRaw);
      if (!validated.success) {
        setJsonError(t("builder.domainBuilder.invalidJsonSchema"));
        return;
      }
      setJsonError(null);
      onChange(validated.data);
    } catch {
      setJsonError(t("builder.domainBuilder.invalidJsonSyntax"));
    }
  };

  const handleCombinatorChange = (nextCombinator: Combinator): void => {
    if (leaves.length === 0) return;
    onChange(buildDomainFromGroup(nextCombinator, leaves));
  };

  const handleAdd = (): void => {
    const firstField = targetFields[0];
    if (!firstField) return;
    const ops = getOperatorsForFieldType(firstField.type);
    const defaultOp = ops[0] ?? "eq";
    const defaultValue = defaultOp === "isnull" ? true : firstField.type === "boolean" ? true : "";
    onChange(
      buildDomainFromGroup(combinator, [
        ...leaves,
        { field: firstField.apiName, op: defaultOp, value: defaultValue },
      ]),
    );
  };

  const handleFieldChange = (idx: number, nextFieldApiName: string): void => {
    const targetField = targetFields.find((f) => f.apiName === nextFieldApiName);
    const ops = getOperatorsForFieldType(targetField?.type);
    const existing = leaves[idx];
    const nextOp = existing && ops.includes(existing.op) ? existing.op : (ops[0] ?? "eq");
    const nextValue =
      nextOp === "isnull" ? true : targetField?.type === "boolean" ? true : (existing?.value ?? "");
    const next = leaves.map((leaf, i) =>
      i === idx ? { field: nextFieldApiName, op: nextOp, value: nextValue } : leaf,
    );
    onChange(buildDomainFromGroup(combinator, next));
  };

  const handleUpdate = (idx: number, patch: Partial<FilterLeaf>): void => {
    const next = leaves.map((leaf, i) => (i === idx ? { ...leaf, ...patch } : leaf));
    onChange(buildDomainFromGroup(combinator, next));
  };

  const handleRemove = (idx: number): void => {
    const next = leaves.filter((_, i) => i !== idx);
    onChange(buildDomainFromGroup(combinator, next));
  };

  return (
    <div className="space-y-2 border-t border-border pt-2.5" data-testid={`${testIdPrefix}-editor`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Label>{t("builder.fieldEditor.relation.domainLabel")}</Label>
          {!jsonMode && !isComplex && leaves.length > 1 && (
            <div
              className="inline-flex rounded-md border border-input bg-background p-0.5 text-[11px]"
              role="group"
              aria-label={t("builder.domainBuilder.matchModeLabel")}
            >
              <button
                type="button"
                data-testid={`${testIdPrefix}-match-and`}
                onClick={() => handleCombinatorChange("and")}
                className={`rounded px-2 py-0.5 font-medium transition-colors ${
                  combinator === "and"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {t("builder.domainBuilder.matchAll")}
              </button>
              <button
                type="button"
                data-testid={`${testIdPrefix}-match-or`}
                onClick={() => handleCombinatorChange("or")}
                className={`rounded px-2 py-0.5 font-medium transition-colors ${
                  combinator === "or"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {t("builder.domainBuilder.matchAny")}
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid={`${testIdPrefix}-json-toggle`}
            onClick={handleToggleJson}
            className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
          >
            <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {jsonMode
                ? t("builder.domainBuilder.visualView")
                : t("builder.domainBuilder.jsonView")}
            </span>
          </Button>
          {!jsonMode && !isComplex && targetFields.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid={`${testIdPrefix}-add-btn`}
              onClick={handleAdd}
              className="h-7 gap-1 px-2 text-xs"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("builder.fieldEditor.relation.addDomainCondition")}</span>
            </Button>
          )}
        </div>
      </div>

      {jsonMode ? (
        <div className="space-y-1.5">
          <textarea
            dir="ltr"
            rows={5}
            aria-label={t("builder.domainBuilder.jsonTextareaLabel")}
            data-testid={`${testIdPrefix}-json-input`}
            value={jsonText}
            onChange={(e) => {
              setJsonText(e.target.value);
              setJsonError(null);
            }}
            placeholder='{"field":"active","op":"eq","value":true}'
            className="w-full rounded-md border border-input bg-background px-2.5 py-2 font-mono text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          {jsonError && (
            <p
              role="alert"
              data-testid={`${testIdPrefix}-json-error`}
              className="text-xs text-destructive"
            >
              {jsonError}
            </p>
          )}
          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setJsonText("");
                setJsonError(null);
                onChange(null);
              }}
              className="h-7 px-2 text-xs text-muted-foreground"
            >
              {t("builder.fieldEditor.relation.clearDomain")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid={`${testIdPrefix}-json-apply`}
              onClick={handleApplyJson}
              className="h-7 px-2.5 text-xs"
            >
              {t("builder.domainBuilder.applyJson")}
            </Button>
          </div>
        </div>
      ) : isComplex ? (
        <div className="flex items-center justify-between rounded-md border border-border bg-background px-2.5 py-1.5 text-xs">
          <span className="text-muted-foreground">
            {t("builder.fieldEditor.relation.complexDomainNotice")}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onChange(null)}
            data-testid={`${testIdPrefix}-clear-btn`}
            className="h-6 px-2 text-xs text-destructive"
          >
            {t("builder.fieldEditor.relation.clearDomain")}
          </Button>
        </div>
      ) : leaves.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {t("builder.fieldEditor.relation.domainEmpty")}
        </p>
      ) : (
        <div className="space-y-1.5">
          {leaves.map((leaf, idx) => {
            const targetField = targetFields.find((f) => f.apiName === leaf.field);
            const ops = getOperatorsForFieldType(targetField?.type);
            const selectOptions =
              targetField?.type === "select" && targetField.config
                ? extractSelectOptions(targetField.config)
                : [];
            return (
              <div
                key={`${idx}-${leaf.field}`}
                className="flex flex-wrap items-center gap-1.5"
                data-testid={`${testIdPrefix}-row-${idx}`}
              >
                <select
                  aria-label={t("builder.fieldEditor.relation.domainFieldLabel")}
                  data-testid={`${testIdPrefix}-field-${idx}`}
                  value={leaf.field}
                  onChange={(e) => handleFieldChange(idx, e.target.value)}
                  className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                >
                  {targetFields.map((f) => (
                    <option key={f.apiName} value={f.apiName}>
                      {f.label}
                    </option>
                  ))}
                </select>

                <select
                  aria-label={t("builder.fieldEditor.relation.domainOpLabel")}
                  data-testid={`${testIdPrefix}-op-${idx}`}
                  value={leaf.op}
                  onChange={(e) => {
                    const nextOp = e.target.value as FilterOperator;
                    handleUpdate(idx, {
                      op: nextOp,
                      value: nextOp === "isnull" ? true : (leaf.value ?? ""),
                    });
                  }}
                  className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                >
                  {ops.map((op) => (
                    <option key={op} value={op}>
                      {t(`list.operators.${op}`, { defaultValue: op })}
                    </option>
                  ))}
                </select>

                {leaf.op === "isnull" ? (
                  <select
                    aria-label={t("builder.fieldEditor.relation.domainValueLabel")}
                    data-testid={`${testIdPrefix}-value-${idx}`}
                    value={leaf.value === false ? "false" : "true"}
                    onChange={(e) => handleUpdate(idx, { value: e.target.value === "true" })}
                    className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="true">{t("builder.fieldEditor.relation.isEmptyTrue")}</option>
                    <option value="false">{t("builder.fieldEditor.relation.isEmptyFalse")}</option>
                  </select>
                ) : targetField?.type === "boolean" ? (
                  <select
                    aria-label={t("builder.fieldEditor.relation.domainValueLabel")}
                    data-testid={`${testIdPrefix}-value-${idx}`}
                    value={leaf.value === true ? "true" : "false"}
                    onChange={(e) => handleUpdate(idx, { value: e.target.value === "true" })}
                    className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="true">{t("common.yes")}</option>
                    <option value="false">{t("common.no")}</option>
                  </select>
                ) : targetField?.type === "select" && selectOptions.length > 0 ? (
                  <select
                    aria-label={t("builder.fieldEditor.relation.domainValueLabel")}
                    data-testid={`${testIdPrefix}-value-${idx}`}
                    value={
                      leaf.value === undefined || leaf.value === null ? "" : String(leaf.value)
                    }
                    onChange={(e) => handleUpdate(idx, { value: e.target.value })}
                    className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="">{t("builder.domainBuilder.selectValuePlaceholder")}</option>
                    {selectOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <Input
                    type={
                      targetField?.type === "date"
                        ? "date"
                        : targetField?.type === "number"
                          ? "number"
                          : "text"
                    }
                    aria-label={t("builder.fieldEditor.relation.domainValueLabel")}
                    data-testid={`${testIdPrefix}-value-${idx}`}
                    value={
                      leaf.value === undefined || leaf.value === null ? "" : String(leaf.value)
                    }
                    onChange={(e) =>
                      handleUpdate(idx, {
                        value: parseDomainLeafValue(e.target.value, targetField?.type),
                      })
                    }
                    className="h-8 w-36 text-xs"
                  />
                )}

                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  data-testid={`${testIdPrefix}-remove-${idx}`}
                  aria-label={t("builder.fieldEditor.relation.removeDomainCondition")}
                  onClick={() => handleRemove(idx)}
                  className="h-8 w-8 text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
