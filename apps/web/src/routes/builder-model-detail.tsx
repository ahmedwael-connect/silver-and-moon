import {
  API_NAME_PATTERN,
  type CatalogResponse,
  type DesiredModelSpec,
  type DriftDiscrepancy,
  type FieldDto,
  type ModelVerificationReport,
  type ModelWithFieldsDto,
} from "@erp/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Copy,
  ExternalLink,
  Layers,
  Lock,
  Pencil,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Undo2,
} from "lucide-react";
import {
  type FormEvent,
  type ReactElement,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { Link, useBlocker, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { ErrorState } from "@/components/state/ErrorState";
import { NotFoundPage } from "@/components/state/NotFoundPage";
import { PageLoading } from "@/components/state/PageLoading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/features/auth/AuthContext";
import {
  archiveModelDesiredSpec,
  type DraftField,
  modelToDesiredSpec,
} from "@/features/builder/draft";
import {
  applyOperations,
  draftToDesiredSpec,
  type EditOperation,
  fieldDtoToDraftField,
  summarizeOperations,
} from "@/features/builder/edit-operations";
import { BuilderSplitStudio } from "@/features/builder/BuilderSplitStudio";
import { FieldEditorDialog } from "@/features/builder/FieldEditorDialog";
import { duplicateDraftField } from "@/features/builder/field-presets";
import { FieldPresetsDialog } from "@/features/builder/FieldPresetsDialog";
import { FormLayoutBuilderCard } from "@/features/builder/FormLayoutBuilderCard";
import { ModelLivePreviewPane } from "@/features/builder/ModelLivePreviewPane";
import { ModelSettingsPanel } from "@/features/builder/ModelSettingsPanel";
import { ModelStatButtonsCard } from "@/features/builder/ModelStatButtonsCard";
import { ModelViewsConfigCard } from "@/features/builder/ModelViewsConfigCard";
import { OneToManyWizardDialog } from "@/features/builder/OneToManyWizardDialog";
import { PlanReviewDialog } from "@/features/builder/PlanReviewDialog";
import { type RebaseConflict, rebaseOperations } from "@/features/builder/rebase";
import { ModelActionsCard } from "@/features/builder/automation/ModelActionsCard";
import { ModelActivityTypesCard } from "@/features/builder/automation/ModelActivityTypesCard";
import { SettingsSchemaCard } from "@/features/builder/SettingsSchemaCard";
import { ModelRulesCard } from "@/features/builder/automation/ModelRulesCard";
import { ModelIndexesCard } from "@/features/builder/ModelIndexesCard";
import { ModelDocConversionsCard } from "@/features/builder/doc-conversions/ModelDocConversionsCard";
import { ModelAutomationsCard } from "@/features/builder/automations/ModelAutomationsCard";
import { ModelLedgerCard } from "@/features/builder/ModelLedgerCard";
import { ModelRecordRulesCard } from "@/features/builder/ModelRecordRulesCard";
import { ModelWorkflowCard } from "@/features/builder/automation/ModelWorkflowCard";
import { ModelEmailTemplatesCard } from "@/features/builder/email/ModelEmailTemplatesCard";
import { ModelPrintTemplatesCard } from "@/features/builder/print/ModelPrintTemplatesCard";
import { ModelScriptsCard } from "@/features/builder/scripts/ModelScriptsCard";
import { useMetaOverview } from "@/features/builder/useMetaOverview";
import { useUnsavedChanges } from "@/features/records/UnsavedChangesContext";
import { fetchModelChanges, fetchModelDetail, verifyModel } from "@/lib/api/meta";
import { queryKeys } from "@/lib/query-keys";

function formatFieldConfigSummary(field: FieldDto): string {
  if (field.type === "decimal") {
    const precision = typeof field.config.precision === "number" ? field.config.precision : 18;
    const scale = typeof field.config.scale === "number" ? field.config.scale : 4;
    return `${precision}, ${scale}`;
  }
  if (field.type === "select" && Array.isArray(field.config.options)) {
    return `${field.config.options.length}`;
  }
  if (field.type === "many_to_one" && field.relation) {
    return field.relation.onDelete;
  }
  return "—";
}

function formatDiscrepancyMessage(d: DriftDiscrepancy, fields: FieldDto[], t: TFunction): string {
  const matchedField = fields.find(
    (f) =>
      f.physicalColumn === d.target ||
      d.target.includes(f.physicalColumn) ||
      f.apiName === d.target ||
      d.target.startsWith(`${f.apiName} (`) ||
      f.id === d.target,
  );
  const fieldLabel = matchedField
    ? `${matchedField.label} (${matchedField.apiName})`
    : t("builder.modelDetail.structureHeading");
  return t(`builder.modelDetail.integrityKinds.${d.kind}`, { field: fieldLabel });
}

const WORKBENCH_TABS = ["fields", "views", "automation", "documents", "security", "all"] as const;
type ModelWorkbenchTab = (typeof WORKBENCH_TABS)[number];

function parseWorkbenchTab(raw: string | null): ModelWorkbenchTab {
  if (raw && (WORKBENCH_TABS as readonly string[]).includes(raw)) {
    return raw as ModelWorkbenchTab;
  }
  return "fields";
}

export function BuilderModelDetailPage(): ReactElement {
  const { app: appApiName = "", model: modelApiName = "" } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = parseWorkbenchTab(searchParams.get("tab"));
  const setActiveTab = useCallback(
    (next: ModelWorkbenchTab): void => {
      const params = new URLSearchParams(searchParams);
      if (next === "fields") {
        params.delete("tab");
      } else {
        params.set("tab", next);
      }
      setSearchParams(params, { replace: true });
    },
    [searchParams, setSearchParams],
  );
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const overviewQuery = useMetaOverview();
  const { setFormDirty, isGuardBypassed } = useUnsavedChanges();

  const [verifyReport, setVerifyReport] = useState<ModelVerificationReport | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  const [renameOpen, setRenameOpen] = useState(false);
  const [renameLabel, setRenameLabel] = useState("");
  const [renameApiName, setRenameApiName] = useState("");
  const [renameErrors, setRenameErrors] = useState<{ label?: string; apiName?: string }>({});

  const [editMode, setEditMode] = useState(false);
  const [editingBase, setEditingBase] = useState<ModelWithFieldsDto | null>(null);
  const [staleConflictDetected, setStaleConflictDetected] = useState(false);
  const [rebaseReport, setRebaseReport] = useState<{
    conflicts: RebaseConflict[];
    droppedReorder: boolean;
  } | null>(null);
  const [operations, setOperations] = useState<EditOperation[]>([]);
  const [backfills, setBackfills] = useState<Record<string, unknown>>({});
  const opCounterRef = useRef(0);
  const nextOpId = useCallback((): string => {
    opCounterRef.current += 1;
    return `op_${opCounterRef.current}`;
  }, []);

  const [fieldDialogState, setFieldDialogState] = useState<{
    open: boolean;
    editingKey: string | null;
    isNew: boolean;
    initialField: DraftField | null;
    originalField: FieldDto | null;
  }>({
    open: false,
    editingKey: null,
    isNew: false,
    initialField: null,
    originalField: null,
  });

  const [planDialogState, setPlanDialogState] = useState<{
    open: boolean;
    mode: "rename" | "archive" | "edit";
    title: string;
    desiredSpec: DesiredModelSpec | null;
  }>({ open: false, mode: "rename", title: "", desiredSpec: null });

  const overviewApp = overviewQuery.data?.apps.find((a) => a.apiName === appApiName);
  const overviewModel = overviewApp?.models.find((m) => m.apiName === modelApiName);
  const modelId = overviewModel?.id ?? "";

  const [settingsCleanupNotices, setSettingsCleanupNotices] = useState<string[]>([]);
  const [o2mWizardOpen, setO2mWizardOpen] = useState(false);
  const [presetsOpen, setPresetsOpen] = useState(false);
  useEffect(() => {
    setSettingsCleanupNotices([]);
  }, [modelId]);

  const detailQuery = useQuery({
    queryKey: queryKeys.meta.model(modelId),
    queryFn: ({ signal }) => fetchModelDetail(modelId, signal),
    enabled: modelId.length > 0,
  });

  const changesQuery = useQuery({
    queryKey: queryKeys.meta.changes(modelId),
    queryFn: ({ signal }) => fetchModelChanges(modelId, signal),
    enabled: modelId.length > 0,
  });

  const model = detailQuery.data ?? null;
  const hasPendingChanges = editMode && operations.length > 0;

  useEffect(() => {
    setFormDirty(hasPendingChanges);
    return () => {
      setFormDirty(false);
    };
  }, [hasPendingChanges, setFormDirty]);

  useEffect(() => {
    if (!hasPendingChanges) {
      return;
    }
    const handleBeforeUnload = (e: BeforeUnloadEvent): void => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [hasPendingChanges]);

  const blocker = useBlocker(
    useCallback(
      ({
        currentLocation,
        nextLocation,
      }: {
        currentLocation: { pathname: string };
        nextLocation: { pathname: string };
      }) => {
        if (!hasPendingChanges || isGuardBypassed()) {
          return false;
        }
        return currentLocation.pathname !== nextLocation.pathname;
      },
      [hasPendingChanges, isGuardBypassed],
    ),
  );

  const draftModel = useMemo(
    () =>
      model
        ? applyOperations(model, operations)
        : { fields: [], removedFieldIds: new Set<string>() },
    [model, operations],
  );

  const changeSummary = useMemo(
    () =>
      model
        ? summarizeOperations(model, operations)
        : { addedCount: 0, changedCount: 0, removedCount: 0, reordered: false, items: [] },
    [model, operations],
  );

  const handleBackfillChange = useCallback((fieldKey: string, value: unknown): void => {
    setBackfills((prev) => {
      if (value === undefined) {
        return Object.fromEntries(Object.entries(prev).filter(([k]) => k !== fieldKey));
      }
      return { ...prev, [fieldKey]: value };
    });
  }, []);

  const handleUndoStepByFieldKey = useCallback((fieldKey: string): void => {
    setOperations((prev) => {
      const next = prev
        .filter((op) => {
          if (op.kind === "add_field" && op.clientKey === fieldKey) return false;
          if (op.kind === "edit_field" && op.fieldId === fieldKey) return false;
          if (op.kind === "remove_field" && op.fieldId === fieldKey) return false;
          return true;
        })
        .map((op) =>
          op.kind === "reorder"
            ? { ...op, order: op.order.filter((item) => item !== fieldKey) }
            : op,
        );
      if (next.length === 0) {
        setPlanDialogState((p) => ({ ...p, open: false }));
      }
      return next;
    });
    setBackfills((prev) =>
      Object.fromEntries(Object.entries(prev).filter(([k]) => k !== fieldKey)),
    );
  }, []);

  const editDesiredSpec = useMemo(() => {
    if (!model || planDialogState.mode !== "edit" || !planDialogState.open) {
      return null;
    }
    return draftToDesiredSpec(model, operations, new Map(Object.entries(backfills)));
  }, [model, planDialogState.mode, planDialogState.open, operations, backfills]);

  const activePlanDesiredSpec =
    planDialogState.mode === "edit" ? editDesiredSpec : planDialogState.desiredSpec;

  if (overviewQuery.isPending) {
    return <PageLoading />;
  }

  if (overviewQuery.isError) {
    return <ErrorState error={overviewQuery.error} onRetry={() => void overviewQuery.refetch()} />;
  }

  if (!overviewApp || !overviewModel) {
    return <NotFoundPage />;
  }

  if (detailQuery.isPending) {
    return <PageLoading />;
  }

  if (detailQuery.isError || !model) {
    return <ErrorState error={detailQuery.error} onRetry={() => void detailQuery.refetch()} />;
  }
  const companies = user?.companies ?? [];
  const defaultCompany = companies.find((c) => c.isDefault) ?? companies[0];

  const extensionSourceByFieldApi = new Map<string, string>();
  const childFieldsByRelation: Record<string, { apiName: string; label: string; type: string }[]> =
    {};
  if (defaultCompany) {
    const cachedCatalog = queryClient.getQueryData<CatalogResponse>(
      queryKeys.catalog.byCompany(defaultCompany.code),
    );
    const catalogModel = cachedCatalog?.apps
      .find((a) => a.apiName === appApiName)
      ?.models.find((m) => m.apiName === model.apiName);
    for (const cf of catalogModel?.fields ?? []) {
      if (cf.extensionSourceApp) {
        extensionSourceByFieldApi.set(cf.apiName, cf.extensionSourceApp);
      }
    }
    for (const field of model.fields) {
      if (
        field.type === "one_to_many" &&
        field.relation?.targetAppApiName &&
        field.relation?.targetModelApiName
      ) {
        const targetModel = cachedCatalog?.apps
          .find((a) => a.apiName === field.relation?.targetAppApiName)
          ?.models.find((m) => m.apiName === field.relation?.targetModelApiName);
        if (targetModel) {
          childFieldsByRelation[field.apiName] = targetModel.fields.map((tf) => ({
            apiName: tf.apiName,
            label: tf.label,
            type: tf.type,
          }));
        }
      }
    }
  }

  const handleVerify = async (): Promise<void> => {
    setVerifying(true);
    setVerifyError(null);
    try {
      const report = await verifyModel(model.id);
      setVerifyReport(report);
    } catch {
      setVerifyError(t("errors.UNKNOWN"));
    } finally {
      setVerifying(false);
    }
  };

  const handleDiscardAll = (): void => {
    setOperations([]);
    setBackfills({});
    setEditingBase(null);
    setStaleConflictDetected(false);
    setRebaseReport(null);
    setEditMode(false);
  };

  const handleReloadAndReapply = async (): Promise<void> => {
    const refreshed = await detailQuery.refetch();
    const latest = refreshed.data ?? model;
    if (editingBase) {
      const result = rebaseOperations(editingBase, latest, operations);
      setOperations(result.rebasedOperations);
      setEditingBase(latest);
      setStaleConflictDetected(false);
      if (result.conflicts.length > 0 || result.droppedReorder) {
        setRebaseReport({
          conflicts: result.conflicts,
          droppedReorder: result.droppedReorder,
        });
      } else {
        setRebaseReport(null);
      }
    } else {
      setEditingBase(latest);
      setStaleConflictDetected(false);
    }
  };

  const handleUndoOperation = (operationId: string): void => {
    setOperations((prev) => prev.filter((op) => op.id !== operationId));
  };

  const handleUndoRemoveByFieldId = (fieldId: string): void => {
    setOperations((prev) =>
      prev.filter((op) => !(op.kind === "remove_field" && op.fieldId === fieldId)),
    );
  };

  const handleMoveField = (index: number, delta: -1 | 1): void => {
    const target = index + delta;
    if (target < 0 || target >= draftModel.fields.length) {
      return;
    }
    const keys = draftModel.fields.map((entry) => entry.key);
    const [moved] = keys.splice(index, 1);
    if (moved) {
      keys.splice(target, 0, moved);
    }
    setOperations((prev) => [
      ...prev.filter((op) => op.kind !== "reorder"),
      { id: nextOpId(), kind: "reorder", order: keys },
    ]);
  };

  const handleSaveFieldDialog = (saved: DraftField): void => {
    if (!fieldDialogState.editingKey) {
      const clientKey = saved.clientKey || `c_${Date.now()}`;
      setOperations((prev) => [
        ...prev,
        { id: nextOpId(), kind: "add_field", clientKey, field: { ...saved, clientKey } },
      ]);
      return;
    }

    const editingKey = fieldDialogState.editingKey;
    if (fieldDialogState.isNew) {
      setOperations((prev) =>
        prev.map((op) =>
          op.kind === "add_field" && op.clientKey === editingKey
            ? { ...op, field: { ...saved, clientKey: editingKey } }
            : op,
        ),
      );
      return;
    }

    const original = fieldDialogState.originalField;
    if (!original) {
      return;
    }
    const originalDraft = fieldDtoToDraftField(original);
    const patch: Partial<DraftField> = {};
    if (saved.label !== originalDraft.label) patch.label = saved.label;
    if (saved.apiName !== originalDraft.apiName) patch.apiName = saved.apiName;
    if (saved.type !== originalDraft.type) patch.type = saved.type;
    if (saved.required !== originalDraft.required) patch.required = saved.required;
    if (saved.unique !== originalDraft.unique) patch.unique = saved.unique;
    if (saved.decimalPrecision !== originalDraft.decimalPrecision) {
      patch.decimalPrecision = saved.decimalPrecision;
    }
    if (saved.decimalScale !== originalDraft.decimalScale) {
      patch.decimalScale = saved.decimalScale;
    }
    if (JSON.stringify(saved.selectOptions) !== JSON.stringify(originalDraft.selectOptions)) {
      patch.selectOptions = saved.selectOptions;
    }
    if (saved.targetModelId !== originalDraft.targetModelId) {
      patch.targetModelId = saved.targetModelId;
    }
    if (saved.onDelete !== originalDraft.onDelete) {
      patch.onDelete = saved.onDelete;
    }
    if ((saved.inverseFieldId ?? "") !== (originalDraft.inverseFieldId ?? "")) {
      patch.inverseFieldId = saved.inverseFieldId ?? "";
    }
    if (JSON.stringify(saved.columns ?? []) !== JSON.stringify(originalDraft.columns ?? [])) {
      patch.columns = saved.columns;
    }
    if (JSON.stringify(saved.sumColumns ?? []) !== JSON.stringify(originalDraft.sumColumns ?? [])) {
      patch.sumColumns = saved.sumColumns;
    }
    if (JSON.stringify(saved.domain ?? null) !== JSON.stringify(originalDraft.domain ?? null)) {
      patch.domain = saved.domain ?? null;
    }
    if ((saved.allowLinkExisting ?? true) !== (originalDraft.allowLinkExisting ?? true)) {
      patch.allowLinkExisting = saved.allowLinkExisting;
    }
    if ((saved.allowCreateNew ?? true) !== (originalDraft.allowCreateNew ?? true)) {
      patch.allowCreateNew = saved.allowCreateNew;
    }
    if ((saved.allowReassign ?? false) !== (originalDraft.allowReassign ?? false)) {
      patch.allowReassign = saved.allowReassign;
    }
    if ((saved.defaultValue ?? null) !== (originalDraft.defaultValue ?? null)) {
      patch.defaultValue = saved.defaultValue ?? null;
    }
    if ((saved.sequenceId ?? "") !== (originalDraft.sequenceId ?? "")) {
      patch.sequenceId = saved.sequenceId ?? "";
    }
    if (saved.widget !== originalDraft.widget) {
      patch.widget = saved.widget;
    }
    if (
      JSON.stringify(saved.displayStyle ?? null) !==
      JSON.stringify(originalDraft.displayStyle ?? null)
    ) {
      patch.displayStyle = saved.displayStyle;
    }
    if (JSON.stringify(saved.related ?? null) !== JSON.stringify(originalDraft.related ?? null)) {
      patch.related = saved.related ?? null;
    }
    if (JSON.stringify(saved.autoFill ?? null) !== JSON.stringify(originalDraft.autoFill ?? null)) {
      patch.autoFill = saved.autoFill ?? null;
    }

    setOperations((prev) => {
      const withoutPrevEdit = prev.filter(
        (op) => !(op.kind === "edit_field" && op.fieldId === editingKey),
      );
      if (Object.keys(patch).length === 0) {
        return withoutPrevEdit;
      }
      return [
        ...withoutPrevEdit,
        { id: nextOpId(), kind: "edit_field", fieldId: editingKey, patch },
      ];
    });
  };

  const handleRemoveField = (key: string, isNew: boolean): void => {
    if (isNew) {
      setOperations((prev) =>
        prev
          .filter((op) => !(op.kind === "add_field" && op.clientKey === key))
          .map((op) =>
            op.kind === "reorder" ? { ...op, order: op.order.filter((item) => item !== key) } : op,
          ),
      );
      return;
    }
    setOperations((prev) => [...prev, { id: nextOpId(), kind: "remove_field", fieldId: key }]);
  };

  const handleInsertPresetFields = (fields: DraftField[]): void => {
    setOperations((prev) => [
      ...prev,
      ...fields.map((field) => ({
        id: nextOpId(),
        kind: "add_field" as const,
        clientKey: field.clientKey,
        field,
      })),
    ]);
    toast.success(t("builder.presets.insertedToast", { count: fields.length }));
  };

  const handleDuplicateField = (source: DraftField): void => {
    const existingNames = draftModel.fields
      .filter((entry) => !draftModel.removedFieldIds.has(entry.key))
      .map((entry) => entry.field.apiName);
    const duplicated = duplicateDraftField(source, existingNames);
    setOperations((prev) => [
      ...prev,
      {
        id: nextOpId(),
        kind: "add_field",
        clientKey: duplicated.clientKey,
        field: duplicated,
      },
    ]);
    toast.success(t("builder.presets.duplicatedToast", { apiName: duplicated.apiName }));
  };

  const handleReviewChanges = (): void => {
    setPlanDialogState({
      open: true,
      mode: "edit",
      title: t("builder.editMode.reviewDialogTitle"),
      desiredSpec: null,
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{model.label}</h1>
            <Badge variant="secondary">
              {model.scope === "company"
                ? t("builder.models.scopeCompany")
                : t("builder.models.scopeShared")}
            </Badge>
            <Badge variant="outline">
              {t("builder.models.revision", { revision: model.revision })}
            </Badge>
            {model.packageManaged && (
              <Badge data-testid="model-locked-badge" variant="secondary">
                <Lock className="me-1 h-3 w-3" aria-hidden="true" />
                {t("builder.packages.vendorManagedBadge")}
              </Badge>
            )}
          </div>
          <p className="mt-1 font-mono text-xs text-muted-foreground">{model.apiName}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            data-testid="verify-model-btn"
            disabled={verifying}
            onClick={() => void handleVerify()}
          >
            <ShieldCheck className="me-2 h-4 w-4" aria-hidden="true" />
            <span>
              {verifying
                ? t("builder.modelDetail.checkingIntegrity")
                : t("builder.modelDetail.integrityCheck")}
            </span>
          </Button>
          <Button
            type="button"
            variant="outline"
            data-testid="rename-model-btn"
            disabled={editMode || Boolean(model.packageManaged)}
            onClick={() => {
              setRenameLabel(model.label);
              setRenameApiName(model.apiName);
              setRenameErrors({});
              setRenameOpen(true);
            }}
          >
            <Pencil className="me-2 h-4 w-4" aria-hidden="true" />
            <span>{t("builder.modelDetail.renameModel")}</span>
          </Button>
          <Button
            type="button"
            variant="destructive"
            data-testid="archive-model-btn"
            disabled={editMode || Boolean(model.packageManaged)}
            onClick={() => {
              setPlanDialogState({
                open: true,
                mode: "archive",
                title: t("builder.modelDetail.archiveDialogTitle"),
                desiredSpec: archiveModelDesiredSpec(),
              });
            }}
          >
            <Trash2 className="me-2 h-4 w-4" aria-hidden="true" />
            <span>{t("builder.modelDetail.archiveModel")}</span>
          </Button>
          {defaultCompany ? (
            <Button asChild variant="secondary" data-testid="open-in-app-btn">
              <Link to={`/c/${defaultCompany.code}/apps/${appApiName}/${model.apiName}`}>
                <ExternalLink className="me-2 h-4 w-4" aria-hidden="true" />
                <span>{t("builder.modelDetail.openInApp")}</span>
              </Link>
            </Button>
          ) : (
            <Button
              type="button"
              variant="secondary"
              disabled
              title={t("builder.modelDetail.openInAppDisabled")}
              data-testid="open-in-app-btn"
            >
              <ExternalLink className="me-2 h-4 w-4" aria-hidden="true" />
              <span>{t("builder.modelDetail.openInApp")}</span>
            </Button>
          )}
        </div>
      </div>

      {verifyError && (
        <div
          role="alert"
          className="rounded-md border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {verifyError}
        </div>
      )}

      {verifyReport && (
        <div
          data-testid="integrity-report"
          role="status"
          className={
            verifyReport.clean
              ? "flex items-start gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200"
              : "space-y-2 rounded-md border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-sm text-amber-950 dark:bg-amber-950/60 dark:text-amber-200"
          }
        >
          {verifyReport.clean ? (
            <>
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t("builder.modelDetail.integrityClean")}</span>
            </>
          ) : (
            <>
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div className="space-y-1">
                <div className="font-medium">
                  {t("builder.modelDetail.integrityDrift", {
                    count: verifyReport.discrepancies.length,
                  })}
                </div>
                <ul className="list-disc ps-5">
                  {verifyReport.discrepancies.map((d, idx) => (
                    <li key={`${d.kind}-${idx}`}>{formatDiscrepancyMessage(d, model.fields, t)}</li>
                  ))}
                </ul>
              </div>
            </>
          )}
        </div>
      )}

      <nav
        role="tablist"
        aria-label={t("builder.workbenchTabs.ariaLabel")}
        className="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-muted/40 p-1"
      >
        {WORKBENCH_TABS.map((tabId) => {
          const isSelected = activeTab === tabId;
          return (
            <button
              key={tabId}
              type="button"
              role="tab"
              aria-selected={isSelected}
              data-testid={`model-workbench-tab-${tabId}`}
              onClick={() => setActiveTab(tabId)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                isSelected
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:bg-background/60 hover:text-foreground"
              }`}
            >
              {t(`builder.workbenchTabs.${tabId}`)}
            </button>
          );
        })}
      </nav>

      {(activeTab === "fields" || activeTab === "all") && (
        <BuilderSplitStudio
          editor={
            <>
              <Card>
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                  <CardTitle>{t("builder.modelDetail.structureHeading")}</CardTitle>
                  <div className="flex flex-wrap items-center gap-2">
                    {!editMode ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-testid="edit-structure-btn"
                        onClick={() => {
                          setEditingBase(model);
                          setStaleConflictDetected(false);
                          setRebaseReport(null);
                          setEditMode(true);
                        }}
                      >
                        <Pencil className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t("builder.editMode.editStructure")}</span>
                      </Button>
                    ) : (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          data-testid="edit-add-field-btn"
                          onClick={() =>
                            setFieldDialogState({
                              open: true,
                              editingKey: null,
                              isNew: true,
                              initialField: null,
                              originalField: null,
                            })
                          }
                        >
                          <Plus className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                          <span>{t("builder.editMode.addField")}</span>
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          data-testid="edit-insert-preset-btn"
                          onClick={() => setPresetsOpen(true)}
                        >
                          <Layers className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                          <span>{t("builder.presets.insertButton")}</span>
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          data-testid="edit-add-o2m-wizard-btn"
                          onClick={() => setO2mWizardOpen(true)}
                        >
                          <Plus className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                          <span>{t("builder.o2mWizard.addButton")}</span>
                        </Button>
                        {operations.length === 0 && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            data-testid="done-editing-btn"
                            onClick={() => setEditMode(false)}
                          >
                            <span>{t("builder.editMode.doneEditing")}</span>
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  {editMode &&
                    (staleConflictDetected ||
                      (editingBase !== null && model.revision !== editingBase.revision)) && (
                      <div
                        role="alert"
                        data-testid="model-conflict-banner"
                        className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-sm text-amber-950 dark:bg-amber-950/60 dark:text-amber-200"
                      >
                        <div className="space-y-0.5">
                          <div className="font-semibold">{t("builder.rebase.conflictTitle")}</div>
                          <p className="text-xs">
                            {t("builder.rebase.conflictBody", { revision: model.revision })}
                          </p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          data-testid="reload-and-reapply-btn"
                          onClick={() => void handleReloadAndReapply()}
                        >
                          {t("builder.rebase.reloadAndReapply")}
                        </Button>
                      </div>
                    )}

                  {editMode && rebaseReport && (
                    <div
                      role="status"
                      data-testid="rebase-conflicts-list"
                      className="space-y-1.5 rounded-md border border-destructive/40 bg-destructive/5 px-4 py-3 text-xs"
                    >
                      <div className="font-semibold text-destructive">
                        {t("builder.rebase.conflictsHeading")}
                      </div>
                      <ul className="list-disc space-y-1 ps-5">
                        {rebaseReport.conflicts.map((c) => (
                          <li key={c.operationId}>
                            {c.kind === "add_name_taken"
                              ? t("builder.rebase.conflictAddTaken", { field: c.fieldLabel })
                              : c.kind === "field_removed"
                                ? t("builder.rebase.conflictFieldRemoved", { field: c.fieldLabel })
                                : t("builder.rebase.conflictProperty", { field: c.fieldLabel })}
                          </li>
                        ))}
                        {rebaseReport.droppedReorder && (
                          <li>{t("builder.rebase.droppedReorder")}</li>
                        )}
                      </ul>
                    </div>
                  )}

                  {editMode && (
                    <div
                      data-testid="pending-changes-bar"
                      className="space-y-3 rounded-md border border-border bg-muted/30 p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                          <span className="font-medium">
                            {t("builder.editMode.pendingChanges")}
                          </span>
                          {operations.length === 0 ? (
                            <span className="text-muted-foreground">
                              {t("builder.editMode.noChanges")}
                            </span>
                          ) : (
                            <>
                              {changeSummary.addedCount > 0 && (
                                <Badge variant="secondary" data-testid="pending-added-count">
                                  {t("builder.editMode.summaryAdded", {
                                    count: changeSummary.addedCount,
                                  })}
                                </Badge>
                              )}
                              {changeSummary.changedCount > 0 && (
                                <Badge variant="secondary" data-testid="pending-changed-count">
                                  {t("builder.editMode.summaryChanged", {
                                    count: changeSummary.changedCount,
                                  })}
                                </Badge>
                              )}
                              {changeSummary.removedCount > 0 && (
                                <Badge
                                  variant="outline"
                                  className="border-destructive/50 bg-destructive/10 text-destructive"
                                  data-testid="pending-removed-count"
                                >
                                  {t("builder.editMode.summaryRemoved", {
                                    count: changeSummary.removedCount,
                                  })}
                                </Badge>
                              )}
                              {changeSummary.reordered && (
                                <Badge variant="outline" data-testid="pending-reordered-badge">
                                  {t("builder.editMode.summaryReordered")}
                                </Badge>
                              )}
                            </>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            data-testid="discard-all-btn"
                            onClick={handleDiscardAll}
                          >
                            {t("builder.editMode.discardAll")}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            data-testid="review-changes-btn"
                            disabled={operations.length === 0}
                            onClick={handleReviewChanges}
                          >
                            {t("builder.editMode.reviewChanges")}
                          </Button>
                        </div>
                      </div>

                      {changeSummary.items.length > 0 && (
                        <ul data-testid="pending-changes-list" className="space-y-1.5 text-xs">
                          {changeSummary.items.map((item) => (
                            <li
                              key={item.operationId}
                              data-testid={`pending-item-${item.operationId}`}
                              className="flex flex-wrap items-center justify-between gap-2 rounded border border-border/60 bg-background px-2.5 py-1.5"
                            >
                              <span>
                                <span className="font-medium">{item.label}</span>
                                {item.changedProps && item.changedProps.length > 0 && (
                                  <span className="ms-2 text-muted-foreground">
                                    {item.changedProps.join(", ")}
                                  </span>
                                )}
                              </span>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                data-testid={`undo-op-${item.operationId}`}
                                onClick={() => handleUndoOperation(item.operationId)}
                              >
                                <Undo2 className="me-1 h-3 w-3" aria-hidden="true" />
                                <span>{t("builder.editMode.undo")}</span>
                              </Button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}

                  <div className="overflow-x-auto" tabIndex={0}>
                    <table className="w-full border-collapse text-start text-sm">
                      <thead>
                        <tr className="border-b border-border text-xs uppercase text-muted-foreground">
                          <th className="py-2 pe-4 font-medium">
                            {t("builder.modelDetail.columns.label")}
                          </th>
                          <th className="py-2 pe-4 font-medium">
                            {t("builder.modelDetail.columns.apiName")}
                          </th>
                          <th className="py-2 pe-4 font-medium">
                            {t("builder.modelDetail.columns.type")}
                          </th>
                          <th className="py-2 pe-4 font-medium">
                            {t("builder.modelDetail.columns.required")}
                          </th>
                          <th className="py-2 pe-4 font-medium">
                            {t("builder.modelDetail.columns.unique")}
                          </th>
                          <th className="py-2 pe-4 font-medium">
                            {t("builder.modelDetail.columns.config")}
                          </th>
                          <th className="py-2 pe-4 font-medium">
                            {t("builder.modelDetail.columns.target")}
                          </th>
                          {editMode && (
                            <th className="py-2 font-medium">
                              {t("builder.editMode.actionsColumn")}
                            </th>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {(editMode
                          ? draftModel.fields
                          : model.fields.map((f) => ({
                              key: f.id,
                              isNew: false,
                              original: f,
                              field: fieldDtoToDraftField(f),
                            }))
                        ).map((entry, idx, arr) => {
                          const isRemoved =
                            !entry.isNew && draftModel.removedFieldIds.has(entry.key);
                          const isModified =
                            !entry.isNew &&
                            !isRemoved &&
                            operations.some(
                              (op) => op.kind === "edit_field" && op.fieldId === entry.key,
                            );
                          const origField = entry.original;
                          const configSummary = entry.isNew
                            ? entry.field.type === "decimal"
                              ? `${entry.field.decimalPrecision}, ${entry.field.decimalScale}`
                              : entry.field.type === "select"
                                ? `${entry.field.selectOptions.length}`
                                : entry.field.type === "many_to_one"
                                  ? entry.field.onDelete
                                  : "—"
                            : origField
                              ? formatFieldConfigSummary(origField)
                              : "—";

                          return (
                            <tr
                              key={entry.key}
                              data-testid={`structure-field-row-${entry.field.apiName}`}
                              className={`border-b border-border/60 last:border-b-0 ${
                                isRemoved ? "bg-destructive/5 opacity-65" : ""
                              }`}
                            >
                              <td className="py-2.5 pe-4 font-medium">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className={isRemoved ? "line-through" : ""}>
                                    {entry.field.label}
                                  </span>
                                  {origField?.packageManaged && (
                                    <Badge variant="outline" className="text-xs">
                                      <Lock className="me-1 h-3 w-3" aria-hidden="true" />
                                      {t("builder.packages.vendorManagedBadge")}
                                    </Badge>
                                  )}
                                  {extensionSourceByFieldApi.has(entry.field.apiName) && (
                                    <Badge
                                      variant="outline"
                                      data-testid={`field-ext-source-${entry.field.apiName}`}
                                      className="font-mono text-[11px] text-muted-foreground"
                                    >
                                      {t("builder.modelExtensions.fromSourceApp", {
                                        app: extensionSourceByFieldApi.get(entry.field.apiName),
                                      })}
                                    </Badge>
                                  )}
                                  {entry.isNew && (
                                    <Badge variant="secondary">
                                      {t("builder.editMode.newBadge")}
                                    </Badge>
                                  )}
                                  {isModified && (
                                    <Badge variant="outline">
                                      {t("builder.editMode.modifiedBadge")}
                                    </Badge>
                                  )}
                                  {isRemoved && (
                                    <Badge
                                      variant="outline"
                                      className="border-destructive/50 bg-destructive/10 text-destructive"
                                    >
                                      {t("builder.editMode.willBeArchived")}
                                    </Badge>
                                  )}
                                </div>
                                {isRemoved && (
                                  <p className="mt-0.5 text-xs text-muted-foreground">
                                    {t("builder.editMode.archiveExplain")}
                                  </p>
                                )}
                              </td>
                              <td
                                className={`py-2.5 pe-4 font-mono text-xs ${isRemoved ? "line-through" : ""}`}
                              >
                                {entry.field.apiName}
                              </td>
                              <td className="py-2.5 pe-4">
                                {t(`builder.fieldEditor.types.${entry.field.type}`)}
                              </td>
                              <td className="py-2.5 pe-4">
                                {entry.field.required ? t("common.yes") : t("common.no")}
                              </td>
                              <td className="py-2.5 pe-4">
                                {entry.field.unique ? t("common.yes") : t("common.no")}
                              </td>
                              <td className="py-2.5 pe-4 font-mono text-xs">{configSummary}</td>
                              <td className="py-2.5 pe-4">
                                {origField?.relation?.targetAppApiName &&
                                origField?.relation?.targetModelApiName &&
                                entry.field.type === "many_to_one" ? (
                                  <Link
                                    to={`/builder/apps/${origField.relation.targetAppApiName}/models/${origField.relation.targetModelApiName}`}
                                    className="text-primary underline-offset-4 hover:underline"
                                  >
                                    {origField.relation.targetModelLabel ??
                                      origField.relation.targetModelApiName}
                                  </Link>
                                ) : (
                                  <span className="text-muted-foreground">
                                    {t("form.booleanEmpty")}
                                  </span>
                                )}
                              </td>
                              {editMode && (
                                <td className="py-2.5">
                                  {isRemoved ? (
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      data-testid={`undo-remove-${entry.field.apiName}`}
                                      onClick={() => handleUndoRemoveByFieldId(entry.key)}
                                    >
                                      <Undo2 className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                                      <span>{t("builder.editMode.undo")}</span>
                                    </Button>
                                  ) : (
                                    <div className="flex items-center gap-1">
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        disabled={idx === 0}
                                        aria-label={`${t("builder.wizard.moveUp")} ${entry.field.label}`}
                                        data-testid={`field-move-up-${entry.field.apiName}`}
                                        onClick={() => handleMoveField(idx, -1)}
                                      >
                                        <ArrowUp className="h-4 w-4" aria-hidden="true" />
                                      </Button>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        disabled={idx === arr.length - 1}
                                        aria-label={`${t("builder.wizard.moveDown")} ${entry.field.label}`}
                                        data-testid={`field-move-down-${entry.field.apiName}`}
                                        onClick={() => handleMoveField(idx, 1)}
                                      >
                                        <ArrowDown className="h-4 w-4" aria-hidden="true" />
                                      </Button>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        disabled={Boolean(origField?.packageManaged)}
                                        aria-label={`${t("builder.presets.duplicateField")} ${entry.field.label}`}
                                        data-testid={`field-duplicate-${entry.field.apiName}`}
                                        onClick={() => handleDuplicateField(entry.field)}
                                      >
                                        <Copy className="h-4 w-4" aria-hidden="true" />
                                      </Button>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        disabled={Boolean(origField?.packageManaged)}
                                        data-testid={`field-edit-${entry.field.apiName}`}
                                        onClick={() =>
                                          setFieldDialogState({
                                            open: true,
                                            editingKey: entry.key,
                                            isNew: entry.isNew,
                                            initialField: entry.field,
                                            originalField: entry.original,
                                          })
                                        }
                                      >
                                        {t("builder.wizard.editField")}
                                      </Button>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        disabled={Boolean(origField?.packageManaged)}
                                        className="text-destructive hover:text-destructive"
                                        data-testid={`field-remove-${entry.field.apiName}`}
                                        onClick={() => handleRemoveField(entry.key, entry.isNew)}
                                      >
                                        {t("builder.wizard.removeField")}
                                      </Button>
                                    </div>
                                  )}
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>
            </>
          }
          preview={
            <ModelLivePreviewPane
              modelLabel={model.label}
              modelApiName={model.apiName}
              fields={(editMode
                ? draftModel.fields.filter((entry) => !draftModel.removedFieldIds.has(entry.key))
                : model.fields
                    .filter((f) => f.status === "active")
                    .map((f) => ({
                      key: f.id,
                      isNew: false,
                      original: f,
                      field: fieldDtoToDraftField(f),
                    }))
              ).map((entry) => ({
                id: entry.key,
                field: entry.field,
                isNew: entry.isNew,
              }))}
              formLayout={model.settings?.formLayout ?? null}
              displayTemplate={model.settings?.displayTemplate ?? null}
              displayFieldId={model.settings?.displayFieldId ?? null}
            />
          }
        />
      )}

      {(activeTab === "fields" || activeTab === "all") && (
        <Card id="change-log-panel" data-testid="change-log-panel">
          <CardHeader>
            <CardTitle>{t("builder.modelDetail.changeLogHeading")}</CardTitle>
          </CardHeader>
          <CardContent>
            {changesQuery.isPending && <PageLoading />}
            {changesQuery.isError && (
              <ErrorState error={changesQuery.error} onRetry={() => void changesQuery.refetch()} />
            )}
            {changesQuery.data && changesQuery.data.length === 0 && (
              <p className="text-sm text-muted-foreground">
                {t("builder.modelDetail.changeLogEmpty")}
              </p>
            )}
            {changesQuery.data && changesQuery.data.length > 0 && (
              <ul className="space-y-3">
                {changesQuery.data.map((entry) => (
                  <li
                    key={entry.id}
                    data-testid={`change-log-entry-${entry.revisionTo}`}
                    className="rounded-md border border-border p-3 text-sm"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline">
                          {t("builder.modelDetail.revisionBadge", {
                            from: entry.revisionFrom,
                            to: entry.revisionTo,
                          })}
                        </Badge>
                        <Badge variant="secondary">
                          {t(`builder.planReview.classes.${entry.highestClass}`)}
                        </Badge>
                        {entry.appliedBy && (
                          <span className="text-xs text-muted-foreground">
                            {t("builder.modelDetail.byActor", {
                              actor: entry.appliedByName ?? entry.appliedBy,
                            })}
                          </span>
                        )}
                      </div>
                      <time
                        dateTime={entry.appliedAt}
                        title={entry.appliedAt}
                        className="text-xs text-muted-foreground"
                      >
                        {new Date(entry.appliedAt).toLocaleString()}
                      </time>
                    </div>
                    <p className="mt-1.5 text-muted-foreground">{entry.summary}</p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      {(activeTab === "views" || activeTab === "all") && model.status === "active" && (
        <div data-testid="model-workbench-panel-views" className="space-y-6">
          <ModelSettingsPanel
            model={model}
            disabled={hasPendingChanges}
            cleanupDescriptions={settingsCleanupNotices}
            onDismissCleanup={() => setSettingsCleanupNotices([])}
            onReloadModel={async () => {
              await detailQuery.refetch();
            }}
          />
          <ModelStatButtonsCard model={model} disabled={hasPendingChanges} />
          <ModelViewsConfigCard
            model={model}
            disabled={hasPendingChanges}
            onReloadModel={async () => {
              await detailQuery.refetch();
            }}
          />
          <FormLayoutBuilderCard
            model={model}
            disabled={hasPendingChanges}
            onReloadModel={async () => {
              await detailQuery.refetch();
            }}
          />
        </div>
      )}

      {(activeTab === "automation" || activeTab === "all") && (
        <div data-testid="model-workbench-panel-automation" className="space-y-6">
          <ModelWorkflowCard appId={model.appId} modelId={model.id} fields={model.fields} />
          <ModelAutomationsCard modelId={model.id} modelLabel={model.label} fields={model.fields} />
          <ModelDocConversionsCard
            modelId={model.id}
            fields={model.fields}
            apps={overviewQuery.data?.apps ?? []}
          />
          <ModelRulesCard modelId={model.id} fields={model.fields} />
          <ModelActionsCard appId={model.appId} modelId={model.id} fields={model.fields} />
          <ModelScriptsCard
            appId={model.appId}
            modelId={model.id}
            apps={overviewQuery.data?.apps ?? []}
          />
          <ModelActivityTypesCard appId={model.appId} modelId={model.id} />
        </div>
      )}

      {(activeTab === "documents" || activeTab === "all") && (
        <div data-testid="model-workbench-panel-documents" className="space-y-6">
          <ModelPrintTemplatesCard
            modelId={model.id}
            modelLabel={model.label}
            fields={model.fields}
            appApiName={appApiName}
            modelApiName={model.apiName}
            companyId={defaultCompany?.id ?? null}
            childFieldsByRelation={childFieldsByRelation}
          />
          <ModelEmailTemplatesCard
            modelId={model.id}
            modelLabel={model.label}
            fields={model.fields}
          />
        </div>
      )}

      {(activeTab === "security" || activeTab === "all") && (
        <div data-testid="model-workbench-panel-security" className="space-y-6">
          <ModelRecordRulesCard modelId={model.id} locked={Boolean(model.packageManaged)} />
          <ModelLedgerCard model={model} disabled={hasPendingChanges} />
          <ModelIndexesCard modelId={model.id} fields={model.fields} />
          <SettingsSchemaCard appId={model.appId} modelId={model.id} />
        </div>
      )}

      <Dialog open={renameOpen} onOpenChange={setRenameOpen}>
        <DialogContent data-testid="rename-model-dialog">
          <DialogHeader>
            <DialogTitle>{t("builder.modelDetail.renameDialogTitle")}</DialogTitle>
            <DialogDescription>{t("builder.modelDetail.renameDialogDesc")}</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              const errs: { label?: string; apiName?: string } = {};
              if (renameLabel.trim().length === 0) {
                errs.label = t("builder.fieldEditor.errors.labelRequired");
              }
              const trimmedApi = renameApiName.trim();
              if (trimmedApi.length === 0) {
                errs.apiName = t("builder.fieldEditor.errors.apiNameRequired");
              } else if (!API_NAME_PATTERN.test(trimmedApi)) {
                errs.apiName = t("builder.fieldEditor.errors.apiNameInvalid");
              }
              if (Object.keys(errs).length > 0) {
                setRenameErrors(errs);
                return;
              }
              setRenameOpen(false);
              setPlanDialogState({
                open: true,
                mode: "rename",
                title: t("builder.modelDetail.renameDialogTitle"),
                desiredSpec: modelToDesiredSpec(model, {
                  label: renameLabel.trim(),
                  apiName: trimmedApi,
                }),
              });
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="rename-model-label">{t("builder.names.label")}</Label>
              <Input
                id="rename-model-label"
                value={renameLabel}
                aria-invalid={Boolean(renameErrors.label)}
                onChange={(e) => {
                  setRenameLabel(e.target.value);
                  setRenameErrors((prev) => {
                    const next = { ...prev };
                    delete next.label;
                    return next;
                  });
                }}
              />
              {renameErrors.label && (
                <p role="alert" className="text-xs text-destructive">
                  {renameErrors.label}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="rename-model-api-name">{t("builder.names.apiName")}</Label>
              <Input
                id="rename-model-api-name"
                value={renameApiName}
                className="font-mono"
                aria-invalid={Boolean(renameErrors.apiName)}
                onChange={(e) => {
                  setRenameApiName(e.target.value);
                  setRenameErrors((prev) => {
                    const next = { ...prev };
                    delete next.apiName;
                    return next;
                  });
                }}
              />
              {renameErrors.apiName && (
                <p role="alert" className="text-xs text-destructive">
                  {renameErrors.apiName}
                </p>
              )}
            </div>

            <DialogFooter className="gap-2 sm:justify-end">
              <Button type="button" variant="outline" onClick={() => setRenameOpen(false)}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" data-testid="rename-model-review-btn">
                {t("builder.wizard.next")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <FieldPresetsDialog
        open={presetsOpen}
        onOpenChange={setPresetsOpen}
        existingApiNames={draftModel.fields
          .filter((entry) => !draftModel.removedFieldIds.has(entry.key))
          .map((entry) => entry.field.apiName)}
        onInsertFields={handleInsertPresetFields}
      />

      <FieldEditorDialog
        open={fieldDialogState.open}
        onOpenChange={(open) => setFieldDialogState((prev) => ({ ...prev, open }))}
        initialField={fieldDialogState.initialField}
        isEditing={fieldDialogState.editingKey !== null}
        mode="edit_existing"
        originalField={fieldDialogState.originalField}
        modelScope={model.scope}
        existingApiNames={draftModel.fields
          .filter(
            (entry) =>
              entry.key !== fieldDialogState.editingKey &&
              !draftModel.removedFieldIds.has(entry.key),
          )
          .map((entry) => entry.field.apiName)}
        siblingFields={draftModel.fields
          .filter(
            (entry) =>
              entry.key !== fieldDialogState.editingKey &&
              !draftModel.removedFieldIds.has(entry.key),
          )
          .map((entry) => ({
            apiName: entry.field.apiName,
            label: entry.field.label,
            type: entry.field.type,
            config: {
              ...(entry.field.formula ? { formula: entry.field.formula } : {}),
              ...(entry.field.type === "select"
                ? {
                    options: entry.field.selectOptions
                      .filter((o) => o.value.trim().length > 0)
                      .map((o) => ({ value: o.value, label: o.label, color: o.color })),
                  }
                : {}),
            },
          }))}
        overviewApps={overviewQuery.data?.apps ?? []}
        appId={model.appId}
        currentModelId={model.id}
        onOpenO2mWizard={() => setO2mWizardOpen(true)}
        onSave={handleSaveFieldDialog}
      />

      <OneToManyWizardDialog
        open={o2mWizardOpen}
        onOpenChange={setO2mWizardOpen}
        parentModel={model}
        overviewApps={overviewQuery.data?.apps ?? []}
        onCompleted={() => {
          toast.success(t("builder.o2mWizard.successToast"));
          setStaleConflictDetected(false);
          setRebaseReport(null);
          void detailQuery.refetch().then((refreshed) => {
            if (refreshed.data && editMode) {
              setEditingBase(refreshed.data);
            }
          });
          void changesQuery.refetch();
        }}
      />

      <Dialog
        open={blocker.state === "blocked"}
        onOpenChange={(open) => {
          if (!open && blocker.state === "blocked") {
            blocker.reset();
          }
        }}
      >
        <DialogContent data-testid="unsaved-changes-dialog">
          <DialogHeader>
            <DialogTitle>{t("builder.editMode.unsavedTitle")}</DialogTitle>
            <DialogDescription>{t("builder.editMode.unsavedBody")}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              data-testid="unsaved-stay-btn"
              onClick={() => {
                if (blocker.state === "blocked") {
                  blocker.reset();
                }
              }}
            >
              {t("form.actions.stay")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              data-testid="unsaved-leave-btn"
              onClick={() => {
                if (blocker.state === "blocked") {
                  setOperations([]);
                  setBackfills({});
                  setEditMode(false);
                  blocker.proceed();
                }
              }}
            >
              {t("form.actions.leave")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <PlanReviewDialog
        open={planDialogState.open}
        onOpenChange={(next) => setPlanDialogState((prev) => ({ ...prev, open: next }))}
        modelId={model.id}
        modelApiName={model.apiName}
        desiredSpec={activePlanDesiredSpec}
        title={planDialogState.title}
        modelScope={model.scope}
        draftFields={draftModel.fields}
        onBackfillChange={planDialogState.mode === "edit" ? handleBackfillChange : undefined}
        onUndoStep={planDialogState.mode === "edit" ? handleUndoStepByFieldKey : undefined}
        onPlanStale={
          planDialogState.mode === "edit"
            ? () => {
                setStaleConflictDetected(true);
                void detailQuery.refetch();
              }
            : undefined
        }
        onApplied={(result) => {
          if (planDialogState.mode === "archive") {
            navigate(`/builder/apps/${appApiName}`, { replace: true });
          } else if (planDialogState.mode === "edit") {
            const cleanSteps = result.plan.steps
              .filter((step) => step.op === "clear_setting")
              .map((step) => step.description);
            setSettingsCleanupNotices(cleanSteps);
            setOperations([]);
            setBackfills({});
            setEditingBase(null);
            setStaleConflictDetected(false);
            setRebaseReport(null);
            setEditMode(false);
            void queryClient.invalidateQueries({ queryKey: queryKeys.meta.model(model.id) });
            void queryClient.invalidateQueries({ queryKey: queryKeys.meta.changes(model.id) });
            void queryClient.invalidateQueries({ queryKey: queryKeys.meta.overview() });
            void queryClient.invalidateQueries({ queryKey: ["catalog"] });
          } else {
            navigate(`/builder/apps/${appApiName}/models/${result.model.apiName}`, {
              replace: true,
            });
          }
        }}
      />
    </div>
  );
}
