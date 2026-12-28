import {
  type ErrorDetail,
  extractDisplayTemplatePlaceholders,
  extractFilterNodeFields,
  type FieldDto,
  type FormLayout,
  FormLayoutSchema,
  MAX_DEFAULT_COLUMNS,
  MAX_DISPLAY_TEMPLATE_LENGTH,
  type ModelLedgerConfig,
  ModelLedgerConfigSchema,
  type ModelSettings,
  ModelSettingsSchema,
  type ModelViewConfig,
  ModelViewConfigSchema,
  type ModelWithFieldsDto,
  type StatButtonOverride,
  StatButtonOverrideSchema,
} from "@erp/shared";
import { sql } from "kysely";
import type { DbClient } from "../db/client.js";
import { MetadataError } from "./errors.js";
import { generateId } from "./ids.js";
import type { ChangeOp } from "./rebuild/differ.js";
import { getModelWithFields, insertChangeLog } from "./repository.js";

export interface ClearSettingStepInfo {
  targetFieldId: string;
  description: string;
}

export interface CleanedSettingsResult {
  nextSettings: ModelSettings;
  changed: boolean;
  clearSteps: ClearSettingStepInfo[];
}

/**
 * Computes settings cleanup needed after M2 field archive or display-field type change.
 * Renames and reorders leave field IDs intact and require no cleanup.
 */
export function computeCleanedSettings(
  currentSettings: ModelSettings | undefined,
  operations: readonly ChangeOp[],
  fieldsById: ReadonlyMap<string, FieldDto>,
): CleanedSettingsResult {
  const existingDisplayId = currentSettings?.displayFieldId;
  const existingDisplayTemplate = currentSettings?.displayTemplate;
  const existingCols = currentSettings?.defaultColumnIds;
  const existingSoftDelete = currentSettings?.softDelete;
  const existingFormLayout = currentSettings?.formLayout;
  const existingStatButtons = currentSettings?.statButtons;
  const existingLedgerConfig = currentSettings?.ledgerConfig;
  const existingViewConfig = currentSettings?.viewConfig;

  if (
    !existingDisplayId &&
    !existingDisplayTemplate &&
    (!existingCols || existingCols.length === 0) &&
    existingSoftDelete === undefined &&
    !existingFormLayout &&
    (!existingStatButtons || existingStatButtons.length === 0) &&
    existingLedgerConfig === undefined &&
    existingViewConfig === undefined
  ) {
    return { nextSettings: {}, changed: false, clearSteps: [] };
  }

  const archivedFieldIds = new Set<string>();
  const archivedApiNameToId = new Map<string, string>();
  const nonTextFieldIds = new Set<string>();

  for (const op of operations) {
    if (op.kind === "archive_field") {
      archivedFieldIds.add(op.field.id);
      archivedApiNameToId.set(op.field.apiName, op.field.id);
    } else if (
      op.kind === "change_type" &&
      op.current.type === "text" &&
      op.desired.validated.type !== "text"
    ) {
      nonTextFieldIds.add(op.current.id);
    }
  }

  const clearSteps: ClearSettingStepInfo[] = [];
  let nextDisplayId = existingDisplayId;

  if (existingDisplayId) {
    const refLabel = fieldsById.get(existingDisplayId)?.apiName ?? "field";
    if (archivedFieldIds.has(existingDisplayId)) {
      nextDisplayId = undefined;
      clearSteps.push({
        targetFieldId: existingDisplayId,
        description: `The display field setting will be cleared because the field "${refLabel}" is being removed`,
      });
    } else if (nonTextFieldIds.has(existingDisplayId)) {
      nextDisplayId = undefined;
      clearSteps.push({
        targetFieldId: existingDisplayId,
        description: `The display field setting will be cleared because the field "${refLabel}" is no longer a text field`,
      });
    }
  }

  let nextCols: string[] | undefined = existingCols ? [...existingCols] : undefined;
  if (nextCols && nextCols.length > 0) {
    const remaining: string[] = [];
    for (const colId of nextCols) {
      if (archivedFieldIds.has(colId)) {
        const colLabel = fieldsById.get(colId)?.apiName ?? "field";
        clearSteps.push({
          targetFieldId: colId,
          description: `The field "${colLabel}" will be removed from default list columns because the field is being removed`,
        });
      } else {
        remaining.push(colId);
      }
    }
    nextCols = remaining.length > 0 ? remaining : undefined;
  }

  let nextFormLayout: FormLayout | undefined = existingFormLayout;
  if (existingFormLayout) {
    const pruneList = (ids: readonly string[] | undefined): string[] | undefined => {
      if (!ids) return undefined;
      const kept: string[] = [];
      for (const fid of ids) {
        if (archivedFieldIds.has(fid)) {
          const label = fieldsById.get(fid)?.apiName ?? "field";
          clearSteps.push({
            targetFieldId: fid,
            description: `The field "${label}" will be removed from form layout because the field is being removed`,
          });
        } else {
          kept.push(fid);
        }
      }
      return kept;
    };

    const nextHeader = pruneList(existingFormLayout.headerFieldIds);
    const nextHidden = pruneList(existingFormLayout.hiddenFieldIds);
    const nextSections = existingFormLayout.sections?.map((sec) => ({
      ...sec,
      fieldIds: pruneList(sec.fieldIds) ?? [],
    }));
    const nextTabs = existingFormLayout.tabs?.map((tab) => ({
      ...tab,
      fieldIds: pruneList(tab.fieldIds) ?? [],
    }));
    let nextFieldSpans: Record<string, 1 | 2> | undefined;
    if (existingFormLayout.fieldSpans) {
      const keptSpans: Record<string, 1 | 2> = {};
      for (const [fid, span] of Object.entries(existingFormLayout.fieldSpans)) {
        if (!archivedFieldIds.has(fid)) {
          keptSpans[fid] = span;
        }
      }
      if (Object.keys(keptSpans).length > 0) {
        nextFieldSpans = keptSpans;
      }
    }

    nextFormLayout = {
      ...(nextHeader !== undefined ? { headerFieldIds: nextHeader } : {}),
      ...(nextHidden !== undefined ? { hiddenFieldIds: nextHidden } : {}),
      ...(nextSections !== undefined ? { sections: nextSections } : {}),
      ...(nextTabs !== undefined ? { tabs: nextTabs } : {}),
      ...(nextFieldSpans !== undefined ? { fieldSpans: nextFieldSpans } : {}),
    };
  }

  let nextViewConfig: ModelViewConfig | null | undefined = existingViewConfig;
  if (existingViewConfig && archivedApiNameToId.size > 0) {
    let viewChanged = false;
    const pruned: ModelViewConfig = {
      ...(existingViewConfig.defaultView !== undefined
        ? { defaultView: existingViewConfig.defaultView }
        : {}),
      ...(existingViewConfig.defaultSortDir !== undefined
        ? { defaultSortDir: existingViewConfig.defaultSortDir }
        : {}),
    };

    const noteRemoved = (apiName: string, location: string): void => {
      const targetFieldId = archivedApiNameToId.get(apiName);
      if (!targetFieldId) return;
      viewChanged = true;
      clearSteps.push({
        targetFieldId,
        description: `The field "${apiName}" will be removed from view config (${location}) because the field is being removed`,
      });
    };

    if (existingViewConfig.defaultSortField !== undefined) {
      if (archivedApiNameToId.has(existingViewConfig.defaultSortField)) {
        noteRemoved(existingViewConfig.defaultSortField, "defaultSortField");
      } else {
        pruned.defaultSortField = existingViewConfig.defaultSortField;
      }
    }

    if (existingViewConfig.defaultGroupBy !== undefined) {
      if (archivedApiNameToId.has(existingViewConfig.defaultGroupBy)) {
        noteRemoved(existingViewConfig.defaultGroupBy, "defaultGroupBy");
      } else {
        pruned.defaultGroupBy = existingViewConfig.defaultGroupBy;
      }
    }

    if (existingViewConfig.rowDecorations !== undefined) {
      const keptRules = [];
      for (const rule of existingViewConfig.rowDecorations) {
        const refFields = extractFilterNodeFields(rule.condition);
        const archivedRef = refFields.find((f) => archivedApiNameToId.has(f));
        if (archivedRef) {
          noteRemoved(archivedRef, "rowDecorations");
        } else {
          keptRules.push(rule);
        }
      }
      if (keptRules.length > 0) {
        pruned.rowDecorations = keptRules;
      }
    }

    if (existingViewConfig.kanban !== undefined) {
      const k = existingViewConfig.kanban;
      const nextKanban: NonNullable<ModelViewConfig["kanban"]> = {};
      if (k.groupByField !== undefined) {
        if (archivedApiNameToId.has(k.groupByField)) {
          noteRemoved(k.groupByField, "kanban.groupByField");
        } else {
          nextKanban.groupByField = k.groupByField;
        }
      }
      if (k.cardTitleField !== undefined) {
        if (archivedApiNameToId.has(k.cardTitleField)) {
          noteRemoved(k.cardTitleField, "kanban.cardTitleField");
        } else {
          nextKanban.cardTitleField = k.cardTitleField;
        }
      }
      if (k.cardSubtitleField !== undefined) {
        if (archivedApiNameToId.has(k.cardSubtitleField)) {
          noteRemoved(k.cardSubtitleField, "kanban.cardSubtitleField");
        } else {
          nextKanban.cardSubtitleField = k.cardSubtitleField;
        }
      }
      if (k.cardFields !== undefined) {
        const keptCards: string[] = [];
        for (const f of k.cardFields) {
          if (archivedApiNameToId.has(f)) {
            noteRemoved(f, "kanban.cardFields");
          } else {
            keptCards.push(f);
          }
        }
        if (keptCards.length > 0) {
          nextKanban.cardFields = keptCards;
        }
      }
      if (k.subtotalField !== undefined) {
        if (archivedApiNameToId.has(k.subtotalField)) {
          noteRemoved(k.subtotalField, "kanban.subtotalField");
        } else {
          nextKanban.subtotalField = k.subtotalField;
        }
      }
      if (Object.keys(nextKanban).length > 0) {
        pruned.kanban = nextKanban;
      }
    }

    if (existingViewConfig.calendar !== undefined) {
      const c = existingViewConfig.calendar;
      const nextCalendar: NonNullable<ModelViewConfig["calendar"]> = {};
      if (c.dateField !== undefined) {
        if (archivedApiNameToId.has(c.dateField)) {
          noteRemoved(c.dateField, "calendar.dateField");
        } else {
          nextCalendar.dateField = c.dateField;
        }
      }
      if (c.endDateField !== undefined) {
        if (archivedApiNameToId.has(c.endDateField)) {
          noteRemoved(c.endDateField, "calendar.endDateField");
        } else {
          nextCalendar.endDateField = c.endDateField;
        }
      }
      if (c.titleField !== undefined) {
        if (archivedApiNameToId.has(c.titleField)) {
          noteRemoved(c.titleField, "calendar.titleField");
        } else {
          nextCalendar.titleField = c.titleField;
        }
      }
      if (c.colorField !== undefined) {
        if (archivedApiNameToId.has(c.colorField)) {
          noteRemoved(c.colorField, "calendar.colorField");
        } else {
          nextCalendar.colorField = c.colorField;
        }
      }
      if (Object.keys(nextCalendar).length > 0) {
        pruned.calendar = nextCalendar;
      }
    }

    if (viewChanged) {
      nextViewConfig = Object.keys(pruned).length > 0 ? pruned : undefined;
    }
  }

  const nextSettings: ModelSettings = {
    ...(nextDisplayId !== undefined ? { displayFieldId: nextDisplayId } : {}),
    ...(existingDisplayTemplate !== undefined ? { displayTemplate: existingDisplayTemplate } : {}),
    ...(nextCols !== undefined ? { defaultColumnIds: nextCols } : {}),
    ...(existingSoftDelete !== undefined ? { softDelete: existingSoftDelete } : {}),
    ...(nextFormLayout !== undefined ? { formLayout: nextFormLayout } : {}),
    ...(existingStatButtons !== undefined && existingStatButtons.length > 0
      ? { statButtons: existingStatButtons }
      : {}),
    ...(existingLedgerConfig !== undefined ? { ledgerConfig: existingLedgerConfig } : {}),
    ...(nextViewConfig !== undefined ? { viewConfig: nextViewConfig } : {}),
  };

  return {
    nextSettings,
    changed: clearSteps.length > 0,
    clearSteps,
  };
}

const DDL_ADVISORY_LOCK_KEY = 7357001;
const ALLOWED_SETTING_KEYS = new Set([
  "baseRevision",
  "displayFieldId",
  "displayTemplate",
  "defaultColumnIds",
  "softDelete",
  "formLayout",
  "statButtons",
  "ledgerConfig",
  "viewConfig",
]);

interface ParsedSettingsRequest {
  baseRevision: number;
  displayFieldId: string | null;
  hasDisplayTemplateField: boolean;
  displayTemplate: string | null;
  defaultColumnIds: string[] | null;
  softDelete: boolean | undefined;
  hasFormLayoutField: boolean;
  formLayout: FormLayout | null;
  hasStatButtonsField: boolean;
  statButtons: StatButtonOverride[] | null;
  hasLedgerConfigField: boolean;
  ledgerConfig: ModelLedgerConfig | null;
  hasViewConfigField: boolean;
  viewConfig: ModelViewConfig | null;
  preValidationDetails: ErrorDetail[];
}

function parseRawSettingsRequest(rawBody: unknown): ParsedSettingsRequest {
  if (typeof rawBody !== "object" || rawBody === null || Array.isArray(rawBody)) {
    throw new MetadataError("INVALID_INPUT", "Request body must be a JSON object");
  }

  const record = rawBody as Record<string, unknown>;
  const unknownKeys = Object.keys(record).filter((k) => !ALLOWED_SETTING_KEYS.has(k));
  if (unknownKeys.length > 0) {
    throw new MetadataError(
      "SETTINGS_INVALID",
      `Unknown setting key(s): ${unknownKeys.join(", ")}`,
      unknownKeys.map((k) => ({
        code: "SETTINGS_INVALID",
        message: `Unknown setting key "${k}"`,
      })),
    );
  }

  const baseRevRaw = record.baseRevision;
  if (typeof baseRevRaw !== "number" || !Number.isInteger(baseRevRaw) || baseRevRaw < 0) {
    throw new MetadataError("INVALID_INPUT", "baseRevision must be a non-negative integer");
  }

  const preValidationDetails: ErrorDetail[] = [];

  let displayFieldId: string | null = null;
  if (record.displayFieldId !== undefined && record.displayFieldId !== null) {
    if (typeof record.displayFieldId !== "string" || record.displayFieldId.trim().length === 0) {
      preValidationDetails.push({
        field: "displayFieldId",
        code: "SETTINGS_INVALID",
        message: "displayFieldId must be a non-empty field id or null",
      });
    } else {
      displayFieldId = record.displayFieldId;
    }
  }

  let hasDisplayTemplateField = false;
  let displayTemplate: string | null = null;
  if (record.displayTemplate !== undefined) {
    hasDisplayTemplateField = true;
    if (record.displayTemplate !== null) {
      if (typeof record.displayTemplate !== "string") {
        preValidationDetails.push({
          field: "displayTemplate",
          code: "SETTINGS_INVALID",
          message: "displayTemplate must be a string or null",
        });
      } else {
        const trimmed = record.displayTemplate.trim();
        if (trimmed.length > MAX_DISPLAY_TEMPLATE_LENGTH) {
          preValidationDetails.push({
            field: "displayTemplate",
            code: "SETTINGS_INVALID",
            message: `displayTemplate cannot exceed ${MAX_DISPLAY_TEMPLATE_LENGTH} characters`,
          });
        } else {
          displayTemplate = trimmed.length > 0 ? trimmed : null;
        }
      }
    }
  }

  let defaultColumnIds: string[] | null = null;
  if (record.defaultColumnIds !== undefined && record.defaultColumnIds !== null) {
    if (!Array.isArray(record.defaultColumnIds)) {
      preValidationDetails.push({
        field: "defaultColumnIds",
        code: "SETTINGS_INVALID",
        message: "defaultColumnIds must be an array of field ids or null",
      });
    } else if (record.defaultColumnIds.length === 0) {
      preValidationDetails.push({
        field: "defaultColumnIds",
        code: "SETTINGS_INVALID",
        message: "defaultColumnIds must contain at least 1 field or be null",
      });
    } else if (record.defaultColumnIds.length > MAX_DEFAULT_COLUMNS) {
      preValidationDetails.push({
        field: "defaultColumnIds",
        code: "SETTINGS_INVALID",
        message: `defaultColumnIds cannot exceed ${MAX_DEFAULT_COLUMNS} fields`,
      });
    } else {
      const seen = new Set<string>();
      const collected: string[] = [];
      let badItem = false;
      let duplicateItem = false;
      for (const item of record.defaultColumnIds) {
        if (typeof item !== "string" || item.trim().length === 0) {
          badItem = true;
          continue;
        }
        if (seen.has(item)) {
          duplicateItem = true;
          continue;
        }
        seen.add(item);
        collected.push(item);
      }
      if (badItem) {
        preValidationDetails.push({
          field: "defaultColumnIds",
          code: "SETTINGS_INVALID",
          message: "All defaultColumnIds entries must be non-empty field ids",
        });
      }
      if (duplicateItem) {
        preValidationDetails.push({
          field: "defaultColumnIds",
          code: "SETTINGS_INVALID",
          message: "defaultColumnIds must not contain duplicate field ids",
        });
      }
      if (!badItem && !duplicateItem) {
        defaultColumnIds = collected;
      }
    }
  }

  let softDelete: boolean | undefined;
  if (record.softDelete !== undefined) {
    if (typeof record.softDelete !== "boolean") {
      preValidationDetails.push({
        field: "softDelete",
        code: "SETTINGS_INVALID",
        message: "softDelete must be a boolean",
      });
    } else {
      softDelete = record.softDelete;
    }
  }

  let hasFormLayoutField = false;
  let formLayout: FormLayout | null = null;
  if (record.formLayout !== undefined) {
    hasFormLayoutField = true;
    if (record.formLayout !== null) {
      const parsedLayout = FormLayoutSchema.safeParse(record.formLayout);
      if (!parsedLayout.success) {
        preValidationDetails.push({
          field: "formLayout",
          code: "SETTINGS_INVALID",
          message: parsedLayout.error.issues.map((i) => i.message).join("; "),
        });
      } else {
        const seenFields = new Set<string>();
        let hasDupField = false;
        const collectIds = (ids: readonly string[] | undefined): void => {
          for (const id of ids ?? []) {
            if (seenFields.has(id)) {
              hasDupField = true;
            }
            seenFields.add(id);
          }
        };
        collectIds(parsedLayout.data.headerFieldIds);
        collectIds(parsedLayout.data.hiddenFieldIds);
        for (const sec of parsedLayout.data.sections ?? []) {
          collectIds(sec.fieldIds);
        }
        for (const tab of parsedLayout.data.tabs ?? []) {
          collectIds(tab.fieldIds);
        }
        if (hasDupField) {
          preValidationDetails.push({
            field: "formLayout",
            code: "SETTINGS_INVALID",
            message: "formLayout must not contain duplicate field ids",
          });
        } else {
          formLayout = parsedLayout.data;
        }
      }
    }
  }

  let hasStatButtonsField = false;
  let statButtons: StatButtonOverride[] | null = null;
  if (record.statButtons !== undefined) {
    hasStatButtonsField = true;
    if (record.statButtons !== null) {
      if (!Array.isArray(record.statButtons)) {
        preValidationDetails.push({
          field: "statButtons",
          code: "SETTINGS_INVALID",
          message: "statButtons must be an array or null",
        });
      } else {
        const parsedButtons: StatButtonOverride[] = [];
        for (const item of record.statButtons) {
          const parsedBtn = StatButtonOverrideSchema.safeParse(item);
          if (!parsedBtn.success) {
            preValidationDetails.push({
              field: "statButtons",
              code: "SETTINGS_INVALID",
              message: `Invalid statButtons entry: ${parsedBtn.error.issues.map((i) => i.message).join("; ")}`,
            });
          } else {
            parsedButtons.push(parsedBtn.data);
          }
        }
        if (parsedButtons.length === record.statButtons.length) {
          statButtons = parsedButtons;
        }
      }
    }
  }

  let hasLedgerConfigField = false;
  let ledgerConfig: ModelLedgerConfig | null = null;
  if (record.ledgerConfig !== undefined) {
    hasLedgerConfigField = true;
    if (record.ledgerConfig !== null) {
      const parsedLedger = ModelLedgerConfigSchema.safeParse(record.ledgerConfig);
      if (!parsedLedger.success) {
        preValidationDetails.push({
          field: "ledgerConfig",
          code: "SETTINGS_INVALID",
          message: parsedLedger.error.issues.map((i) => i.message).join("; "),
        });
      } else {
        ledgerConfig = parsedLedger.data;
      }
    }
  }

  let hasViewConfigField = false;
  let viewConfig: ModelViewConfig | null = null;
  if (record.viewConfig !== undefined) {
    hasViewConfigField = true;
    if (record.viewConfig !== null) {
      const parsedView = ModelViewConfigSchema.safeParse(record.viewConfig);
      if (!parsedView.success) {
        preValidationDetails.push({
          field: "viewConfig",
          code: "SETTINGS_INVALID",
          message: parsedView.error.issues.map((i) => i.message).join("; "),
        });
      } else {
        viewConfig = parsedView.data;
      }
    }
  }

  return {
    baseRevision: baseRevRaw,
    displayFieldId,
    hasDisplayTemplateField,
    displayTemplate,
    defaultColumnIds,
    softDelete,
    hasFormLayoutField,
    formLayout,
    hasStatButtonsField,
    statButtons,
    hasLedgerConfigField,
    ledgerConfig,
    hasViewConfigField,
    viewConfig,
    preValidationDetails,
  };
}

export async function updateModelSettings(
  db: DbClient,
  modelId: string,
  rawBody: unknown,
  appliedBy: string | null = null,
): Promise<ModelWithFieldsDto> {
  const parsed = parseRawSettingsRequest(rawBody);

  return db.transaction().execute(async (trx) => {
    await sql`SELECT pg_advisory_xact_lock(${DDL_ADVISORY_LOCK_KEY})`.execute(trx);

    const currentModel = await getModelWithFields(trx, modelId, { includeRelationTargets: true });
    if (!currentModel) {
      throw new MetadataError("MODEL_NOT_FOUND", `Model "${modelId}" not found`);
    }
    if (currentModel.status !== "active") {
      throw new MetadataError("MODEL_ARCHIVED", `Model "${currentModel.apiName}" is archived`);
    }
    if (parsed.baseRevision !== currentModel.revision) {
      throw new MetadataError(
        "PLAN_STALE",
        `Model "${currentModel.apiName}" changed to revision ${currentModel.revision}; reload before saving settings`,
      );
    }

    const details: ErrorDetail[] = [...parsed.preValidationDetails];
    const activeById = new Map(currentModel.fields.map((f) => [f.id, f]));
    const activeByApiName = new Map(currentModel.fields.map((f) => [f.apiName, f]));

    if (parsed.displayTemplate !== null) {
      const tokens = extractDisplayTemplatePlaceholders(parsed.displayTemplate);
      const unknownTokens = tokens.filter((tok) => !activeByApiName.has(tok));
      if (unknownTokens.length > 0) {
        details.push({
          field: "displayTemplate",
          code: "SETTINGS_INVALID",
          message: `Unknown displayTemplate placeholder(s): ${unknownTokens.join(", ")}`,
        });
      }
    }

    if (parsed.displayFieldId !== null) {
      const targetField = activeById.get(parsed.displayFieldId);
      if (!targetField) {
        details.push({
          field: "displayFieldId",
          code: "SETTINGS_INVALID",
          message: `Display field "${parsed.displayFieldId}" is not an active field on this model`,
        });
      } else if (targetField.type !== "text") {
        details.push({
          field: "displayFieldId",
          code: "SETTINGS_INVALID",
          message: `Display field "${targetField.apiName}" must be a text field (got "${targetField.type}")`,
        });
      }
    }

    if (parsed.defaultColumnIds !== null) {
      const invalidIds = parsed.defaultColumnIds.filter((id) => !activeById.has(id));
      if (invalidIds.length > 0) {
        details.push({
          field: "defaultColumnIds",
          code: "SETTINGS_INVALID",
          message: `Default column(s) [${invalidIds.join(", ")}] are not active user fields on this model`,
        });
      }
    }

    if (parsed.formLayout !== null) {
      const layoutFieldIds: string[] = [
        ...(parsed.formLayout.headerFieldIds ?? []),
        ...(parsed.formLayout.hiddenFieldIds ?? []),
        ...(parsed.formLayout.sections ?? []).flatMap((s) => s.fieldIds),
        ...(parsed.formLayout.tabs ?? []).flatMap((t) => t.fieldIds),
      ];
      const invalidLayoutIds = layoutFieldIds.filter((id) => !activeById.has(id));
      if (invalidLayoutIds.length > 0) {
        details.push({
          field: "formLayout",
          code: "SETTINGS_INVALID",
          message: `Form layout field(s) [${invalidLayoutIds.join(", ")}] are not active user fields on this model`,
        });
      }
    }

    if (parsed.viewConfig !== null) {
      const vc = parsed.viewConfig;
      const checkViewField = (
        apiName: string | undefined,
        path: string,
        allowSystem = false,
      ): void => {
        if (!apiName) return;
        if (allowSystem && (apiName === "createdAt" || apiName === "updatedAt")) {
          return;
        }
        if (!activeByApiName.has(apiName)) {
          details.push({
            field: `viewConfig.${path}`,
            code: "SETTINGS_INVALID",
            message: `viewConfig.${path} references unknown field "${apiName}"`,
          });
        }
      };

      checkViewField(vc.defaultSortField, "defaultSortField", true);
      checkViewField(vc.defaultGroupBy, "defaultGroupBy");

      if (vc.kanban) {
        checkViewField(vc.kanban.groupByField, "kanban.groupByField");
        checkViewField(vc.kanban.cardTitleField, "kanban.cardTitleField");
        checkViewField(vc.kanban.cardSubtitleField, "kanban.cardSubtitleField");
        checkViewField(vc.kanban.subtotalField, "kanban.subtotalField");
        for (const f of vc.kanban.cardFields ?? []) {
          checkViewField(f, "kanban.cardFields");
        }
      }

      if (vc.calendar) {
        checkViewField(vc.calendar.dateField, "calendar.dateField");
        checkViewField(vc.calendar.endDateField, "calendar.endDateField");
        checkViewField(vc.calendar.titleField, "calendar.titleField");
        checkViewField(vc.calendar.colorField, "calendar.colorField");
      }

      if (vc.rowDecorations) {
        for (let i = 0; i < vc.rowDecorations.length; i += 1) {
          const rule = vc.rowDecorations[i];
          if (!rule) continue;
          const refFields = extractFilterNodeFields(rule.condition);
          for (const f of refFields) {
            checkViewField(f, `rowDecorations[${i}].condition`);
          }
        }
      }
    }

    if (details.length > 0) {
      throw new MetadataError(
        "SETTINGS_INVALID",
        details.map((d) => d.message).join("; "),
        details,
      );
    }

    const resolvedDisplayTemplate = parsed.hasDisplayTemplateField
      ? parsed.displayTemplate
      : (currentModel.settings?.displayTemplate ?? null);
    const resolvedFormLayout = parsed.hasFormLayoutField
      ? parsed.formLayout
      : (currentModel.settings?.formLayout ?? null);
    const resolvedStatButtons = parsed.hasStatButtonsField
      ? parsed.statButtons
      : (currentModel.settings?.statButtons ?? null);
    const resolvedLedgerConfig = parsed.hasLedgerConfigField
      ? parsed.ledgerConfig
      : (currentModel.settings?.ledgerConfig ?? null);
    const resolvedViewConfig = parsed.hasViewConfigField
      ? parsed.viewConfig
      : (currentModel.settings?.viewConfig ?? null);

    const nextSettings: ModelSettings = ModelSettingsSchema.parse({
      ...(parsed.displayFieldId !== null ? { displayFieldId: parsed.displayFieldId } : {}),
      ...(resolvedDisplayTemplate !== null ? { displayTemplate: resolvedDisplayTemplate } : {}),
      ...(parsed.defaultColumnIds !== null ? { defaultColumnIds: parsed.defaultColumnIds } : {}),
      ...(parsed.softDelete !== undefined ? { softDelete: parsed.softDelete } : {}),
      ...(resolvedFormLayout !== null ? { formLayout: resolvedFormLayout } : {}),
      ...(resolvedStatButtons !== null && resolvedStatButtons.length > 0
        ? { statButtons: resolvedStatButtons }
        : {}),
      ...(resolvedLedgerConfig !== null ? { ledgerConfig: resolvedLedgerConfig } : {}),
      ...(resolvedViewConfig !== null ? { viewConfig: resolvedViewConfig } : {}),
    });

    const targetRevision = currentModel.revision + 1;
    await trx
      .updateTable("_sys_models")
      .set({
        settings: nextSettings,
        revision: targetRevision,
      })
      .where("id", "=", modelId)
      .execute();

    const displaySummary =
      nextSettings.displayFieldId !== undefined
        ? (() => {
            const df = activeById.get(nextSettings.displayFieldId);
            return df ? `display field "${df.label}" (${df.apiName})` : "display field set";
          })()
        : "display field automatic";

    const columnsSummary =
      nextSettings.defaultColumnIds !== undefined
        ? `default columns (${nextSettings.defaultColumnIds
            .map((id) => activeById.get(id)?.apiName ?? "field")
            .join(", ")})`
        : "default columns automatic";

    const softDeleteSummary = nextSettings.softDelete
      ? "soft delete enabled"
      : "soft delete disabled";

    await insertChangeLog(trx, {
      id: generateId(),
      appId: currentModel.appId,
      modelId: currentModel.id,
      revisionFrom: currentModel.revision,
      revisionTo: targetRevision,
      planHash: "update_model_settings",
      highestClass: "metadata_only",
      steps: [
        {
          id: "s1",
          op: "update_model_settings",
          class: "metadata_only",
          description: `Update model settings: ${displaySummary}; ${columnsSummary}; ${softDeleteSummary}`,
          sql: [],
        },
      ],
      appliedBy,
    });

    const updated = await getModelWithFields(trx, modelId, { includeRelationTargets: true });
    if (!updated) {
      throw new MetadataError("MODEL_NOT_FOUND", `Model "${modelId}" not found after update`);
    }
    return updated;
  });
}
