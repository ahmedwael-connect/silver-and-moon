import {
  type CatalogCustomView,
  type CatalogField,
  type CatalogModel,
  type DataRecord,
  type DynamicFieldOverride,
  evaluateFieldUiConditions,
  evaluateModelFormulas,
  isFormulaField,
  isSequenceFieldReadonly,
  parseFieldAutoFillConfig,
  parseFieldRelatedConfig,
  validateUuid,
} from "@erp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  ArrowLeft,
  ArrowRightLeft,
  Asterisk,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Info,
  Lock,
  Link2,
  PlusCircle,
  RotateCcw,
  Save,
  Undo2,
  Wrench,
} from "lucide-react";
import { type ReactElement, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Controller, type FieldErrors, type Resolver, useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { Link, useBlocker, useLocation, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { ErrorState } from "@/components/state/ErrorState";
import { ForbiddenPage } from "@/components/state/ForbiddenPage";
import { NotFoundPage } from "@/components/state/NotFoundPage";
import { PageLoading } from "@/components/state/PageLoading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useCatalog } from "@/features/catalog/useCatalog";
import { ActionBar } from "@/features/actions/ActionBar";
import { RecordActionsMenu } from "@/features/actions/RecordActionsMenu";
import { useDeveloperMode } from "@/features/auth/DeveloperModeContext";
import { useOptionalAuth } from "@/features/auth/AuthContext";
import { EmbeddedCustomView } from "@/features/custom-views/EmbeddedCustomView";
import { executeUiEffects } from "@/features/actions/effect-runner";
import { useCompany } from "@/features/companies/CompanyContext";
import { mergeFieldChangeValues, shouldTriggerFieldChange } from "@/features/records/field-change";
import { FIELD_WIDGETS } from "@/features/records/field-widgets";
import { getFieldStyleClasses, resolveFormLayout } from "@/features/records/form-layout-helpers";
import { mapServerErrorToForm } from "@/features/records/form-errors";
import {
  buildFormSchema,
  type FormValues,
  formValuesToCreatePayload,
  formValuesToPatchPayload,
  recordToFormValues,
} from "@/features/records/form-schema";
import { ConflictDialog, DeleteRecordDialog } from "@/features/records/RecordDialogs";
import { RecordChatterDrawer } from "@/features/records/RecordChatterDrawer";
import { getRecordDisplayLabel } from "@/features/records/display-field";
import { pushRecentRecord } from "@/lib/workbench-prefs";
import { RecordPrintMenu } from "@/features/records/RecordPrintMenu";
import { SharePortalLinkDialog } from "@/features/records/SharePortalLinkDialog";
import { ConvertDocumentDialog } from "@/features/records/ConvertDocumentDialog";
import { RecordDocLinksBar } from "@/features/records/RecordDocLinksBar";
import { ReverseEntryDialog } from "@/features/records/ReverseEntryDialog";
import { SendByEmailDialog } from "@/features/records/SendByEmailDialog";
import { SystemInfoPanel } from "@/features/records/SystemInfoPanel";
import { SmartStatButtonsBar } from "@/features/records/SmartStatButtonsBar";
import { SecondaryWorkflowTracksBar } from "@/features/records/SecondaryWorkflowTracksBar";
import { WorkflowStatusBar } from "@/features/records/WorkflowStatusBar";
import {
  getModelWorkflows,
  getPrimaryWorkflow,
  getSecondaryWorkflows,
  isFieldControlledByAnyWorkflow,
  isHiddenWorkflowField,
  isRecordLockedByAnyWorkflow,
} from "@/features/records/workflow-helpers";
import { isRecordArchived, isRecordFormReadOnly } from "@/features/records/history-helpers";
import { evaluateFormUiRules } from "@/features/records/ui-rules";
import {
  applyDynamicOverrideToField,
  mergeDynamicFieldOverrides,
} from "@/features/records/dynamic-overrides";

import { useUnsavedChanges } from "@/features/records/UnsavedChangesContext";
import { clearCatalogEtagCache } from "@/lib/api/catalog";
import { triggerFieldChange, triggerOnLoad } from "@/lib/api/actions";
import {
  createRecord,
  deleteRecord,
  fetchRecord,
  resolveRelatedFields,
  restoreRecord,
  updateRecord,
} from "@/lib/api/data";
import { listRuntimeDocConversions } from "@/lib/api/doc-conversions";
import { getRecordReversalStatus } from "@/lib/api/ledger";
import { ApiError, getErrorMessage } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";

export function RecordFormPage(): ReactElement {
  const { app: appApiName = "", model: modelApiName = "", id: recordId } = useParams();
  const isCreateMode = recordId === undefined;
  const { company } = useCompany();
  const catalogQuery = useCatalog(company.code, company.id);

  if (catalogQuery.isPending) {
    return <PageLoading />;
  }

  if (catalogQuery.isError) {
    return <ErrorState error={catalogQuery.error} onRetry={() => void catalogQuery.refetch()} />;
  }

  const foundApp = catalogQuery.data?.apps.find((a) => a.apiName === appApiName);
  const foundModel = foundApp?.models.find((m) => m.apiName === modelApiName);

  if (!foundModel) {
    return <NotFoundPage />;
  }

  if (isCreateMode && !foundModel.permissions.create) {
    return <ForbiddenPage />;
  }

  if (!isCreateMode && !validateUuid(recordId).ok) {
    return <NotFoundPage />;
  }

  return (
    <RecordFormLoader
      key={`${company.code}:${appApiName}.${modelApiName}:${recordId ?? "new"}`}
      companyCode={company.code}
      companyId={company.id}
      appApiName={appApiName}
      appLabel={foundApp?.label ?? appApiName}
      model={foundModel}
      appCustomViews={foundApp?.customViews ?? []}
      catalogApps={catalogQuery.data?.apps ?? []}
      recordId={recordId ?? null}
      refetchCatalog={async () => {
        clearCatalogEtagCache();
        await catalogQuery.refetch();
      }}
    />
  );
}

interface RecordFormLoaderProps {
  companyCode: string;
  companyId: string | null;
  appApiName: string;
  appLabel: string;
  model: CatalogModel;
  appCustomViews: readonly CatalogCustomView[];
  catalogApps: ReadonlyArray<{ apiName: string; models: CatalogModel[] }>;
  recordId: string | null;
  refetchCatalog: () => Promise<void>;
}

function RecordFormLoader({
  companyCode,
  companyId,
  appApiName,
  appLabel,
  model,
  appCustomViews,
  catalogApps,
  recordId,
  refetchCatalog,
}: RecordFormLoaderProps): ReactElement {
  const expandFields = useMemo(() => {
    return model.fields
      .filter((f) => f.type === "many_to_one" && f.relation?.targetReadable)
      .map((f) => f.apiName);
  }, [model.fields]);

  const recordQuery = useQuery({
    queryKey: queryKeys.data.detail(companyCode, appApiName, model.apiName, recordId ?? "new"),
    queryFn: ({ signal }) =>
      fetchRecord(
        {
          companyId,
          app: appApiName,
          model: model.apiName,
          id: recordId ?? "",
          expand: expandFields,
        },
        signal,
      ),
    enabled: recordId !== null,
    refetchOnWindowFocus: "always",
    retry: (failureCount, err) => {
      if (
        err instanceof ApiError &&
        (err.status === 404 || err.status === 400 || err.status === 403)
      ) {
        return false;
      }
      return failureCount < 1;
    },
  });

  if (recordId !== null) {
    if (recordQuery.isPending) {
      return <PageLoading />;
    }
    if (recordQuery.isError) {
      if (
        recordQuery.error instanceof ApiError &&
        (recordQuery.error.code === "RECORD_NOT_FOUND" ||
          recordQuery.error.code === "INVALID_QUERY" ||
          recordQuery.error.status === 404)
      ) {
        return <NotFoundPage />;
      }
      return (
        <ErrorState
          error={recordQuery.error}
          onRetry={() => {
            void recordQuery.refetch();
          }}
        />
      );
    }
  }

  return (
    <RecordFormEditor
      key={`${appApiName}:${model.apiName}:${recordId ?? "new"}`}
      companyCode={companyCode}
      companyId={companyId}
      appApiName={appApiName}
      appLabel={appLabel}
      model={model}
      appCustomViews={appCustomViews}
      catalogApps={catalogApps}
      initialRecord={recordQuery.data?.data ?? null}
      latestFetchedRecord={recordQuery.data?.data ?? null}
      refetchRecord={async () => {
        const res = await recordQuery.refetch();
        return res.data?.data ?? null;
      }}
      refetchCatalog={refetchCatalog}
    />
  );
}

interface RecordFormEditorProps {
  companyCode: string;
  companyId: string | null;
  appApiName: string;
  appLabel: string;
  model: CatalogModel;
  appCustomViews: readonly CatalogCustomView[];
  catalogApps: ReadonlyArray<{ apiName: string; models: CatalogModel[] }>;
  initialRecord: DataRecord | null;
  latestFetchedRecord: DataRecord | null;
  refetchRecord: () => Promise<DataRecord | null>;
  refetchCatalog: () => Promise<void>;
}

function RecordFormEditor({
  companyCode,
  companyId,
  appApiName,
  appLabel,
  model,
  appCustomViews,
  catalogApps,
  initialRecord,
  latestFetchedRecord,
  refetchRecord,
  refetchCatalog,
}: RecordFormEditorProps): ReactElement {
  const { t } = useTranslation();
  const auth = useOptionalAuth();
  const isAdmin = auth?.user?.roles?.includes("admin") ?? false;
  const dbName = auth?.user?.database ?? "default";
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { setFormDirty, isGuardBypassed } = useUnsavedChanges();
  const { devMode } = useDeveloperMode();

  const formWidgetViews = useMemo(
    () =>
      appCustomViews.filter(
        (v) => v.mountMode === "form_widget" && v.targetModelApiName === model.apiName,
      ),
    [appCustomViews, model.apiName],
  );
  const formOverrideView = useMemo(
    () =>
      appCustomViews.find(
        (v) =>
          v.mountMode === "view_override" &&
          v.targetModelApiName === model.apiName &&
          v.targetViewType === "form",
      ) ?? null,
    [appCustomViews, model.apiName],
  );
  const [forceStandardForm, setForceStandardForm] = useState(
    () => new URLSearchParams(location.search).get("standard") === "1",
  );

  const isCreateMode = initialRecord === null;
  const saveAndNewRef = useRef(false);
  const resolvedLayout = useMemo(() => resolveFormLayout(model), [model]);
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const sec of resolvedLayout.sections) {
      if (sec.collapsed) {
        initial[sec.id] = true;
      }
    }
    return initial;
  });
  const [activeTabId, setActiveTabId] = useState<string>(() => resolvedLayout.tabs[0]?.id ?? "");
  const [loadedRecord, setLoadedRecord] = useState<DataRecord | null>(initialRecord);
  const [isDeleted, setIsDeleted] = useState(false);
  const [sendEmailOpen, setSendEmailOpen] = useState(false);
  const [sharePortalOpen, setSharePortalOpen] = useState(false);
  const [reverseDialogOpen, setReverseDialogOpen] = useState(false);
  const [activeConversion, setActiveConversion] = useState<{
    name: string;
    label: string;
  } | null>(null);
  const isArchived = isRecordArchived(loadedRecord);
  const primaryWorkflow = getPrimaryWorkflow(model);
  const secondaryWorkflows = getSecondaryWorkflows(model);
  const allWorkflows = getModelWorkflows(model);
  const ledgerEnabled = Boolean(model.ledgerConfig?.enabled);
  const conversionsQuery = useQuery({
    queryKey: ["data", companyCode, appApiName, model.apiName, "conversions"],
    queryFn: ({ signal }) =>
      listRuntimeDocConversions(
        {
          companyId,
          app: appApiName,
          model: model.apiName,
        },
        signal,
      ),
    enabled: !isCreateMode && !isDeleted && Boolean(loadedRecord?.id),
  });
  const conversionRules = conversionsQuery.data ?? [];
  const reversalStatusQuery = useQuery({
    queryKey: ["data", companyCode, appApiName, model.apiName, loadedRecord?.id, "reversal"],
    queryFn: ({ signal }) =>
      getRecordReversalStatus(
        {
          companyId,
          app: appApiName,
          model: model.apiName,
          recordId: loadedRecord?.id ?? "",
        },
        signal,
      ),
    enabled: !isCreateMode && !isDeleted && Boolean(loadedRecord?.id) && ledgerEnabled,
  });
  const reversalStatus = reversalStatusQuery.data ?? null;
  const isLedgerImmutable = Boolean(reversalStatus?.isImmutable);
  const isStateLocked = !isCreateMode && isRecordLockedByAnyWorkflow(model, loadedRecord);
  const isReadOnly =
    isRecordFormReadOnly({
      isCreateMode,
      canUpdate: model.permissions.update,
      archived: isArchived,
    }) ||
    isStateLocked ||
    isLedgerImmutable;
  const canDelete =
    !isCreateMode &&
    model.permissions.delete &&
    !isArchived &&
    !isStateLocked &&
    !isLedgerImmutable;
  const canRestore =
    !isCreateMode &&
    isArchived &&
    Boolean(model.softDelete) &&
    (model.permissions.update || model.permissions.delete);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [notFoundBanner, setNotFoundBanner] = useState(false);
  const [backgroundChangedBanner, setBackgroundChangedBanner] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [highlightedFields, setHighlightedFields] = useState<Record<string, string>>({});
  const [conflictKind, setConflictKind] = useState<"save" | "delete" | null>(null);
  const [pendingDirtyAction, setPendingDirtyAction] = useState<(() => void) | null>(null);
  const pendingAfterSaveRef = useRef<(() => void) | null>(null);

  const [dynamicOverrides, setDynamicOverrides] = useState<Record<string, DynamicFieldOverride>>(
    {},
  );
  const dynamicOverridesRef = useRef<Record<string, DynamicFieldOverride>>(dynamicOverrides);
  dynamicOverridesRef.current = dynamicOverrides;

  const allowNavigationRef = useRef(false);
  const inFlightRef = useRef(false);
  const staleHandledRef = useRef(false);

  function buildCreateInitialValues(model: CatalogModel): FormValues {
    const base = recordToFormValues(model, null);
    for (const wf of getModelWorkflows(model)) {
      base[wf.fieldApiName] = wf.initialState;
    }
    return base;
  }

  const initialFormValues = useMemo(() => {
    if (isCreateMode) {
      const base = buildCreateInitialValues(model);
      const routeState = location.state as { duplicateFrom?: Record<string, string> } | null;
      if (routeState?.duplicateFrom && typeof routeState.duplicateFrom === "object") {
        Object.assign(base, routeState.duplicateFrom);
      }
      const searchParams = new URLSearchParams(location.search);
      const rawPrefill = searchParams.get("prefill");
      if (rawPrefill) {
        const colonIdx = rawPrefill.indexOf(":");
        if (colonIdx > 0) {
          const prefillField = rawPrefill.slice(0, colonIdx);
          const prefillValue = rawPrefill.slice(colonIdx + 1);
          const matchingField = model.fields.find((f) => f.apiName === prefillField);
          if (matchingField && matchingField.type === "many_to_one" && prefillValue.length > 0) {
            base[prefillField] = prefillValue;
          }
        }
      }
      for (const wf of allWorkflows) {
        base[wf.fieldApiName] = wf.initialState;
      }
      return base;
    }
    return recordToFormValues(model, loadedRecord);
  }, [model, loadedRecord, isCreateMode, location.state, location.search]);

  const formResolver: Resolver<FormValues> = useCallback(
    async (values) => {
      const schema = buildFormSchema(model, {
        initialValues: initialFormValues,
        mode: isCreateMode ? "create" : "edit",
        t,
        dynamicOverrides: dynamicOverridesRef.current,
        uiRuleState: evaluateFormUiRules(model.uiRules, values),
      });
      const parsed = schema.safeParse(values);
      if (parsed.success) {
        return { values: parsed.data, errors: {} };
      }
      const fieldErrors: FieldErrors<FormValues> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "");
        if (key && !fieldErrors[key]) {
          fieldErrors[key] = { type: "validation", message: issue.message };
        }
      }
      return { values: {}, errors: fieldErrors };
    },
    [model, initialFormValues, isCreateMode, t],
  );

  const {
    control,
    handleSubmit,
    reset,
    watch,
    setError,
    setValue,
    getValues,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: formResolver,
    defaultValues: initialFormValues,
    mode: "onBlur",
  });

  const watchedValues = watch();

  const onLoadKeyRef = useRef<string | null>(null);
  const fieldChangeSeqRef = useRef(0);
  const fieldChangeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (fieldChangeTimerRef.current !== null) {
        clearTimeout(fieldChangeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (isReadOnly || !model.hasOnLoadScript) {
      return;
    }
    const loadKey = `${appApiName}:${model.apiName}:${loadedRecord?.id ?? "new"}`;
    if (onLoadKeyRef.current === loadKey) {
      return;
    }
    onLoadKeyRef.current = loadKey;
    const apiValues = formValuesToCreatePayload(model, getValues());

    void triggerOnLoad({
      companyId,
      app: appApiName,
      model: model.apiName,
      input: {
        values: apiValues,
        recordId: loadedRecord?.id ?? null,
      },
    })
      .then(async (res) => {
        if (onLoadKeyRef.current !== loadKey) {
          return;
        }
        mergeFieldChangeValues(model.fields, res.updates, getValues(), setValue);
        setDynamicOverrides((prev) => mergeDynamicFieldOverrides(prev, res.fieldOverrides));
        if (res.uiEffects && res.uiEffects.length > 0) {
          await executeUiEffects(res.uiEffects, {
            navigate: (path) => navigate(path),
            toast: (message, variant) => {
              if (variant === "success") toast.success(message);
              else if (variant === "warning") toast.warning(message);
              else if (variant === "error") toast.error(message);
              else if (variant === "info") toast.info(message);
              else toast(message);
            },
            onHighlightField: (targetField, msg) => {
              setHighlightedFields((prev) => ({
                ...prev,
                [targetField]: msg ?? "",
              }));
            },
          });
        }
      })
      .catch((err: unknown) => {
        if (onLoadKeyRef.current !== loadKey) {
          return;
        }
        toast.error(getErrorMessage(t, err));
      });
  }, [
    isReadOnly,
    model,
    appApiName,
    companyId,
    loadedRecord?.id,
    getValues,
    setValue,
    navigate,
    t,
  ]);

  const relatedMirrorFields = useMemo(() => {
    const set = new Set<string>();
    for (const f of model.fields) {
      if (parseFieldRelatedConfig(f.config)) {
        set.add(f.apiName);
      }
    }
    return set;
  }, [model.fields]);

  const relatedSourceFields = useMemo(() => {
    const set = new Set<string>();
    for (const f of model.fields) {
      const rel = parseFieldRelatedConfig(f.config);
      if (rel) set.add(rel.viaField);
      const af = parseFieldAutoFillConfig(f.config);
      if (af) set.add(af.viaField);
    }
    return set;
  }, [model.fields]);

  const resolveRelatedSeqRef = useRef(0);
  const triggerResolveRelated = useCallback(
    (fieldName: string, nextValue: string) => {
      if (isReadOnly || !relatedSourceFields.has(fieldName)) {
        return;
      }
      const seq = (resolveRelatedSeqRef.current += 1);
      const snapshotValues: FormValues = { ...getValues(), [fieldName]: nextValue };
      const apiValues = formValuesToCreatePayload(model, snapshotValues);
      void resolveRelatedFields({
        companyId,
        app: appApiName,
        model: model.apiName,
        changedField: fieldName,
        values: apiValues,
      })
        .then((res) => {
          if (seq !== resolveRelatedSeqRef.current) {
            return;
          }
          mergeFieldChangeValues(model.fields, res.patch, getValues(), setValue);
        })
        .catch(() => {
          // Non-fatal preview/auto-fill lookup failure; server enforces related fields on save
        });
    },
    [isReadOnly, relatedSourceFields, getValues, model, companyId, appApiName, setValue],
  );

  const scheduleFieldChange = useCallback(
    (fieldName: string, nextValue: string) => {
      if (isReadOnly || !shouldTriggerFieldChange(model.fieldChangeFields, fieldName)) {
        return;
      }
      if (fieldChangeTimerRef.current !== null) {
        clearTimeout(fieldChangeTimerRef.current);
      }
      fieldChangeTimerRef.current = setTimeout(() => {
        fieldChangeTimerRef.current = null;
        const seq = (fieldChangeSeqRef.current += 1);
        const snapshotValues: FormValues = { ...getValues(), [fieldName]: nextValue };
        const apiValues = formValuesToCreatePayload(model, snapshotValues);

        void triggerFieldChange({
          companyId,
          app: appApiName,
          model: model.apiName,
          input: {
            field: fieldName,
            values: apiValues,
            recordId: loadedRecord?.id ?? null,
          },
        })
          .then(async (res) => {
            if (seq !== fieldChangeSeqRef.current) {
              return;
            }
            mergeFieldChangeValues(model.fields, res.values, getValues(), setValue);
            if (res.fieldOverrides) {
              setDynamicOverrides((prev) => mergeDynamicFieldOverrides(prev, res.fieldOverrides));
            }
            await executeUiEffects(res.uiEffects, {
              navigate: (path) => {
                navigate(path);
              },
              toast: (message, variant) => {
                if (variant === "success") toast.success(message);
                else if (variant === "warning") toast.warning(message);
                else if (variant === "error") toast.error(message);
                else if (variant === "info") toast.info(message);
                else toast(message);
              },
              onHighlightField: (targetField, msg) => {
                setHighlightedFields((prev) => ({
                  ...prev,
                  [targetField]: msg ?? "",
                }));
              },
            });
          })
          .catch((err: unknown) => {
            if (seq !== fieldChangeSeqRef.current) {
              return;
            }
            toast.error(getErrorMessage(t, err));
          });
      }, 300);
    },
    [isReadOnly, model, getValues, companyId, appApiName, loadedRecord?.id, setValue, navigate, t],
  );

  const uiRuleState = useMemo(
    () => evaluateFormUiRules(model.uiRules, watchedValues),
    [model.uiRules, watchedValues],
  );

  // Evaluate no-code formulas live (including cross-line O2M rollups) and derive conditional UI states
  const evaluatedFormRecord = useMemo(() => {
    const hasFormulas = model.fields.some((f) => isFormulaField(f));
    if (!hasFormulas) {
      return watchedValues as Record<string, unknown>;
    }
    const linesByField: Record<string, Record<string, unknown>[]> = {};
    for (const field of model.fields) {
      if (field.type !== "one_to_many") continue;
      const raw = watchedValues[field.apiName];
      if (typeof raw !== "string" || raw.trim().length === 0) {
        linesByField[field.apiName] = [];
        continue;
      }
      try {
        const parsed = JSON.parse(raw) as {
          rows?: Array<{ deleted?: boolean; unlinked?: boolean; data?: Record<string, unknown> }>;
          initialRows?: Record<string, unknown>[];
        };
        if (Array.isArray(parsed.rows)) {
          linesByField[field.apiName] = parsed.rows
            .filter((r) => !r.deleted && !r.unlinked)
            .map((r) => r.data ?? {});
        } else if (Array.isArray(parsed.initialRows)) {
          linesByField[field.apiName] = parsed.initialRows;
        } else if (Array.isArray(parsed)) {
          linesByField[field.apiName] = parsed as Record<string, unknown>[];
        } else {
          linesByField[field.apiName] = [];
        }
      } catch {
        linesByField[field.apiName] = [];
      }
    }
    return evaluateModelFormulas(model.fields, watchedValues as Record<string, unknown>, {
      linesByField,
    });
  }, [model.fields, watchedValues]);

  const fieldConditionsByApiName = useMemo(() => {
    const map = new Map<string, { visible: boolean; readonly: boolean; required: boolean }>();
    for (const field of model.fields) {
      map.set(field.apiName, evaluateFieldUiConditions(field, evaluatedFormRecord));
    }
    return map;
  }, [model.fields, evaluatedFormRecord]);

  const dirtyInfo = useMemo(() => {
    if (isReadOnly) {
      return { dirtyFields: [] as string[], payload: {} };
    }
    return formValuesToPatchPayload(model, watchedValues, initialFormValues);
  }, [isReadOnly, model, watchedValues, initialFormValues]);

  const isDirty = isCreateMode
    ? Object.keys(formValuesToCreatePayload(model, watchedValues)).length > 0
    : dirtyInfo.dirtyFields.length > 0;

  useEffect(() => {
    setFormDirty(isDirty);
    return () => {
      setFormDirty(false);
    };
  }, [isDirty, setFormDirty]);

  // Browser tab close / reload guard
  useEffect(() => {
    if (!isDirty) {
      return;
    }
    const handleBeforeUnload = (e: BeforeUnloadEvent): void => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDirty]);

  // In-app React Router navigation blocker
  const blocker = useBlocker(
    useCallback(
      ({
        currentLocation,
        nextLocation,
      }: {
        currentLocation: { pathname: string };
        nextLocation: { pathname: string };
      }) => {
        if (allowNavigationRef.current || isGuardBypassed() || !isDirty) {
          return false;
        }
        return currentLocation.pathname !== nextLocation.pathname;
      },
      [isDirty, isGuardBypassed],
    ),
  );

  // Background change detection on window focus refetch
  useEffect(() => {
    if (!latestFetchedRecord || !loadedRecord) {
      return;
    }
    if (
      latestFetchedRecord.id === loadedRecord.id &&
      latestFetchedRecord.updatedAt === loadedRecord.updatedAt
    ) {
      return;
    }
    if (!isDirty) {
      setLoadedRecord(latestFetchedRecord);
      reset(recordToFormValues(model, latestFetchedRecord));
      setBackgroundChangedBanner(false);
    } else {
      setBackgroundChangedBanner(true);
    }
  }, [latestFetchedRecord, loadedRecord, isDirty, model, reset]);

  const listPath = `/c/${companyCode}/apps/${appApiName}/${model.apiName}`;

  const resolveTargetModel = useCallback(
    (targetApp: string, targetModelName: string): CatalogModel | undefined => {
      return catalogApps
        .find((a) => a.apiName === targetApp)
        ?.models.find((m) => m.apiName === targetModelName);
    },
    [catalogApps],
  );

  const orderedFields = useMemo(
    () =>
      model.fields
        .slice()
        .sort((a, b) =>
          a.position !== b.position ? a.position - b.position : a.apiName.localeCompare(b.apiName),
        ),
    [model.fields],
  );

  const handleMutationError = useCallback(
    (err: unknown): void => {
      const mapped = mapServerErrorToForm(err, model, t);
      if (mapped.kind === "conflict") {
        setConflictKind("save");
        return;
      }
      if (mapped.kind === "not_found") {
        setNotFoundBanner(true);
        setBannerError(mapped.bannerError);
        return;
      }
      if (mapped.kind === "stale_catalog") {
        setBannerError(mapped.bannerError);
        if (!staleHandledRef.current) {
          staleHandledRef.current = true;
          const preserved = getValues();
          void refetchCatalog().then(() => {
            reset(preserved, { keepValues: true });
          });
        }
        return;
      }
      if (mapped.kind === "permission_denied") {
        setBannerError(mapped.bannerError);
        void refetchCatalog();
        return;
      }
      for (const [fieldName, msgText] of Object.entries(mapped.fieldErrors)) {
        setError(fieldName, { type: "server", message: msgText });
      }
      setBannerError(mapped.bannerError);
    },
    [model, t, getValues, refetchCatalog, reset, setError],
  );

  const createMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      createRecord({
        companyId,
        app: appApiName,
        model: model.apiName,
        payload,
      }),
    onSuccess: (res) => {
      toast.success(t("form.createdToast"));
      void queryClient.invalidateQueries({
        queryKey: ["data", companyCode, appApiName, model.apiName],
      });
      if (saveAndNewRef.current) {
        saveAndNewRef.current = false;
        reset(buildCreateInitialValues(model));
        setFormDirty(false);
        setBannerError(null);
        setHighlightedFields({});
        setDynamicOverrides({});
        onLoadKeyRef.current = null;
        return;
      }
      allowNavigationRef.current = true;
      setFormDirty(false);
      navigate(`${listPath}/${res.data.id}`, { replace: true });
    },
    onError: (err) => {
      handleMutationError(err);
    },
    onSettled: () => {
      inFlightRef.current = false;
    },
  });

  const updateMutation = useMutation({
    mutationFn: (vars: { payload: Record<string, unknown>; ifMatch: string | null }) =>
      updateRecord({
        companyId,
        app: appApiName,
        model: model.apiName,
        id: loadedRecord?.id ?? "",
        payload: vars.payload,
        ifMatch: vars.ifMatch,
      }),
    onSuccess: (res) => {
      toast.success(t("form.savedToast"));
      setBannerError(null);
      setBackgroundChangedBanner(false);
      setConflictKind(null);
      setLoadedRecord(res.data);
      const nextValues = recordToFormValues(model, res.data);
      reset(nextValues);
      queryClient.setQueryData(
        queryKeys.data.detail(companyCode, appApiName, model.apiName, res.data.id),
        res,
      );
      void queryClient.invalidateQueries({
        queryKey: ["data", companyCode, appApiName, model.apiName, "list"],
      });
      const followUp = pendingAfterSaveRef.current;
      pendingAfterSaveRef.current = null;
      if (followUp) {
        followUp();
        return;
      }
      if (saveAndNewRef.current) {
        saveAndNewRef.current = false;
        allowNavigationRef.current = true;
        setFormDirty(false);
        navigate(`${listPath}/new`);
      }
    },
    onError: (err) => {
      pendingAfterSaveRef.current = null;
      handleMutationError(err);
    },
    onSettled: () => {
      inFlightRef.current = false;
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (vars: { ifMatch: string | null }) =>
      deleteRecord({
        companyId,
        app: appApiName,
        model: model.apiName,
        id: loadedRecord?.id ?? "",
        ifMatch: vars.ifMatch,
      }),
    onMutate: async () => {
      const targetId = loadedRecord?.id;
      if (!targetId) return;
      await Promise.all([
        queryClient.cancelQueries({
          queryKey: queryKeys.data.detail(companyCode, appApiName, model.apiName, targetId),
        }),
        queryClient.cancelQueries({
          queryKey: ["data", companyCode, appApiName, model.apiName, targetId],
        }),
        queryClient.cancelQueries({
          queryKey: queryKeys.data.chatter(companyCode, appApiName, model.apiName, targetId),
        }),
        queryClient.cancelQueries({
          queryKey: queryKeys.data.activities(companyCode, appApiName, model.apiName, targetId),
        }),
      ]);
    },
    onSuccess: () => {
      const deletedId = loadedRecord?.id;
      setIsDeleted(true);
      toast.success(model.softDelete ? t("records.archivedToast") : t("form.deletedToast"));
      allowNavigationRef.current = true;
      setFormDirty(false);
      setDeleteDialogOpen(false);
      setConflictKind(null);
      if (deletedId) {
        queryClient.removeQueries({
          queryKey: queryKeys.data.detail(companyCode, appApiName, model.apiName, deletedId),
        });
        queryClient.removeQueries({
          queryKey: ["data", companyCode, appApiName, model.apiName, deletedId],
        });
        queryClient.removeQueries({
          queryKey: queryKeys.data.chatter(companyCode, appApiName, model.apiName, deletedId),
        });
        queryClient.removeQueries({
          queryKey: queryKeys.data.activities(companyCode, appApiName, model.apiName, deletedId),
        });
      }
      void queryClient.invalidateQueries({
        queryKey: ["data", companyCode, appApiName, model.apiName],
        predicate: (query) => !deletedId || !query.queryKey.includes(deletedId),
        refetchType: "inactive",
      });
      navigate(listPath, { replace: true });
    },
    onError: (err) => {
      const mapped = mapServerErrorToForm(err, model, t);
      if (mapped.kind === "conflict") {
        setDeleteDialogOpen(false);
        setConflictKind("delete");
        return;
      }
      setDeleteError(mapped.bannerError ?? t("form.errors.generic"));
    },
  });

  const restoreMutation = useMutation({
    mutationFn: () =>
      restoreRecord({
        companyId,
        app: appApiName,
        model: model.apiName,
        id: loadedRecord?.id ?? "",
      }),
    onSuccess: (res) => {
      const restored = res.data;
      setLoadedRecord(restored);
      reset(recordToFormValues(model, restored));
      setFormDirty(false);
      setBannerError(null);
      toast.success(t("records.restoredToast"));
      void queryClient.invalidateQueries({
        queryKey: ["data", companyCode, appApiName, model.apiName],
      });
    },
    onError: (err) => {
      const mapped = mapServerErrorToForm(err, model, t);
      setBannerError(mapped.bannerError ?? t("form.errors.generic"));
    },
  });

  const submitForm = useCallback(
    (values: FormValues, overwriteWithoutIfMatch = false) => {
      if (inFlightRef.current || isReadOnly) {
        return;
      }
      setBannerError(null);
      setNotFoundBanner(false);

      if (isCreateMode) {
        inFlightRef.current = true;
        const readonlySet = new Set(
          model.fields
            .filter((f) => f.readonly === true || isSequenceFieldReadonly(f))
            .map((f) => f.apiName),
        );
        const o2mFieldNames = new Set(
          model.fields.filter((f) => f.type === "one_to_many").map((f) => f.apiName),
        );
        const rawPayload = formValuesToCreatePayload(model, values);
        // Route O2M create rows exclusively through _draftLines (prevents double-insert).
        const payload: Record<string, unknown> = Object.fromEntries(
          Object.entries(rawPayload).filter(
            ([key]) => !readonlySet.has(key) && !o2mFieldNames.has(key),
          ),
        );
        const draftLines: Record<string, Record<string, unknown>[]> = {};
        for (const field of model.fields) {
          if (field.type !== "one_to_many") continue;
          const raw = values[field.apiName];
          if (typeof raw !== "string" || raw.trim().length === 0) continue;
          try {
            const parsed = JSON.parse(raw) as {
              rows?: Array<{
                deleted?: boolean;
                unlinked?: boolean;
                data?: Record<string, unknown>;
              }>;
            };
            if (!Array.isArray(parsed.rows)) continue;
            const targetModel =
              field.relation && resolveTargetModel
                ? resolveTargetModel(field.relation.app, field.relation.model)
                : undefined;
            const formulaSet = new Set(
              (targetModel?.fields ?? []).filter((f) => isFormulaField(f)).map((f) => f.apiName),
            );
            const activeRows = parsed.rows
              .filter((r) => !r.deleted && !r.unlinked)
              .map((r) => {
                const cleaned: Record<string, unknown> = {};
                for (const [k, v] of Object.entries(r.data ?? {})) {
                  if (formulaSet.has(k)) continue;
                  if (v === "" || v === undefined) continue;
                  cleaned[k] = v;
                }
                return cleaned;
              });
            if (activeRows.length > 0) {
              draftLines[field.apiName] = activeRows;
            }
          } catch {
            // Ignore malformed JSON draft state
          }
        }
        if (Object.keys(draftLines).length > 0) {
          payload._draftLines = draftLines;
        }
        createMutation.mutate(payload);
        return;
      }

      const readonlySet = new Set(
        model.fields
          .filter((f) => f.readonly === true || isSequenceFieldReadonly(f))
          .map((f) => f.apiName),
      );
      const { payload: rawPayload, dirtyFields } = formValuesToPatchPayload(
        model,
        values,
        initialFormValues,
      );
      const payload = Object.fromEntries(
        Object.entries(rawPayload).filter(([key]) => !readonlySet.has(key)),
      );
      if (dirtyFields.filter((name) => name in payload).length === 0) {
        return;
      }
      inFlightRef.current = true;
      updateMutation.mutate({
        payload,
        ifMatch: overwriteWithoutIfMatch ? null : (loadedRecord?.updatedAt ?? null),
      });
    },
    [
      isReadOnly,
      isCreateMode,
      model,
      createMutation,
      initialFormValues,
      updateMutation,
      loadedRecord?.updatedAt,
      resolveTargetModel,
    ],
  );

  const onInvalid = useCallback(
    (errs: Record<string, unknown>) => {
      for (const field of orderedFields) {
        if (errs[field.apiName]) {
          for (const sec of resolvedLayout.sections) {
            if (sec.fields.some((f) => f.apiName === field.apiName)) {
              setCollapsedSections((prev) => ({ ...prev, [sec.id]: false }));
            }
          }
          for (const tab of resolvedLayout.tabs) {
            if (tab.fields.some((f) => f.apiName === field.apiName)) {
              setActiveTabId(tab.id);
            }
          }
          setTimeout(() => {
            document.getElementById(`field-${field.apiName}`)?.focus();
          }, 0);
          break;
        }
      }
    },
    [orderedFields, resolvedLayout],
  );

  const triggerSave = useCallback(() => {
    saveAndNewRef.current = false;
    void handleSubmit((vals) => submitForm(vals, false), onInvalid)();
  }, [handleSubmit, submitForm, onInvalid]);

  const triggerSaveAndNew = useCallback(() => {
    saveAndNewRef.current = true;
    void handleSubmit((vals) => submitForm(vals, false), onInvalid)();
  }, [handleSubmit, submitForm, onInvalid]);

  // Ctrl/Cmd+S, Ctrl/Cmd+Shift+S (Save & New), and Escape (Discard when dirty)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (isReadOnly) return;
        if (e.shiftKey && model.permissions.create) {
          if (isCreateMode || isDirty) {
            triggerSaveAndNew();
          }
        } else if (isCreateMode || isDirty) {
          triggerSave();
        }
      } else if (e.key === "Escape" && isDirty && !isReadOnly) {
        const target = e.target as HTMLElement | null;
        if (target?.closest('[role="dialog"]') || target?.closest('[role="listbox"]')) {
          return;
        }
        e.preventDefault();
        setBannerError(null);
        setBackgroundChangedBanner(false);
        setHighlightedFields({});
        reset(initialFormValues);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    isReadOnly,
    isCreateMode,
    isDirty,
    model.permissions.create,
    triggerSave,
    triggerSaveAndNew,
    reset,
    initialFormValues,
  ]);

  const recordDisplayName = useMemo(() => {
    if (isCreateMode || !loadedRecord) {
      return t("form.createTitle", { model: model.label });
    }
    return getRecordDisplayLabel(loadedRecord, model);
  }, [isCreateMode, loadedRecord, model, t]);

  // Track recently viewed record per company and database
  useEffect(() => {
    if (!isCreateMode && loadedRecord) {
      pushRecentRecord(
        companyCode,
        {
          recordId: loadedRecord.id,
          appApiName,
          appLabel,
          modelApiName: model.apiName,
          modelLabel: model.label,
          displayName: recordDisplayName,
        },
        dbName,
      );
    }
  }, [
    isCreateMode,
    loadedRecord,
    companyCode,
    dbName,
    appApiName,
    appLabel,
    model.apiName,
    model.label,
    recordDisplayName,
  ]);

  const routePagerState = useMemo(() => {
    const raw = location.state as {
      pagerIds?: unknown;
      pagerIndex?: unknown;
      pagerBasePath?: unknown;
    } | null;
    if (
      raw &&
      Array.isArray(raw.pagerIds) &&
      raw.pagerIds.length > 1 &&
      typeof raw.pagerIndex === "number" &&
      raw.pagerIndex >= 0 &&
      raw.pagerIndex < raw.pagerIds.length &&
      typeof raw.pagerBasePath === "string"
    ) {
      return {
        ids: raw.pagerIds.filter((id): id is string => typeof id === "string"),
        index: raw.pagerIndex,
        basePath: raw.pagerBasePath,
      };
    }
    return null;
  }, [location.state]);

  function handleDiscard(): void {
    setBannerError(null);
    setBackgroundChangedBanner(false);
    setHighlightedFields({});
    reset(initialFormValues);
  }

  async function handleReloadFromServer(): Promise<void> {
    setConflictKind(null);
    setBackgroundChangedBanner(false);
    setBannerError(null);
    setHighlightedFields({});
    const fresh = await refetchRecord();
    if (fresh) {
      setLoadedRecord(fresh);
      reset(recordToFormValues(model, fresh));
    } else {
      setNotFoundBanner(true);
      setBannerError(t("form.errors.recordNotFound"));
    }
  }

  const isSaving = createMutation.isPending || updateMutation.isPending;
  const saveDisabled = isReadOnly || isSaving || (!isCreateMode && !isDirty);

  const pageTitle = recordDisplayName;
  const activeStandardBypass =
    forceStandardForm || new URLSearchParams(location.search).get("standard") === "1";

  if (formOverrideView && !activeStandardBypass) {
    return (
      <div className="mx-auto max-w-[1440px] space-y-3" data-testid="form-view-override">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-semibold text-foreground">{pageTitle}</h1>
          {isAdmin && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="standard-view-fallback-btn"
              onClick={() => setForceStandardForm(true)}
            >
              <span>{t("customViews.mount.standardViewFallback")}</span>
            </Button>
          )}
        </div>
        <EmbeddedCustomView
          appApiName={appApiName}
          viewName={formOverrideView.apiName}
          companyCode={companyCode}
          companyId={companyId}
          recordId={loadedRecord?.id ?? null}
          record={loadedRecord ? (loadedRecord as Record<string, unknown>) : null}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1440px] space-y-4">
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-border bg-background/95 py-3 backdrop-blur">
        <div className="min-w-0 space-y-0.5">
          <nav
            aria-label={t("breadcrumbs.label")}
            data-testid="form-breadcrumbs"
            className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground"
          >
            <Link to={`/c/${companyCode}`} className="hover:text-foreground">
              {appLabel}
            </Link>
            <span aria-hidden="true">{t("breadcrumbs.separator")}</span>
            <Link to={listPath} className="hover:text-foreground">
              {model.label}
            </Link>
            <span aria-hidden="true">{t("breadcrumbs.separator")}</span>
            <span className="max-w-[16rem] truncate font-medium text-foreground">
              {isCreateMode ? t("list.newRecord") : pageTitle}
            </span>
          </nav>
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              asChild
              variant="ghost"
              size="sm"
              data-testid="back-to-list-btn"
              className="px-1.5"
            >
              <Link to={listPath} aria-label={t("form.backToList")} title={t("form.backToList")}>
                <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
              </Link>
            </Button>
            <h1
              className="truncate text-xl font-semibold tracking-tight"
              data-testid="form-record-title"
            >
              {pageTitle}
            </h1>
            {isReadOnly && (
              <Badge variant="secondary" data-testid="read-only-badge">
                {t("form.readOnlyBadge")}
              </Badge>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {routePagerState && (
            <div
              data-testid="record-pager"
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-1.5 py-0.5 text-xs"
            >
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-6 w-6"
                disabled={routePagerState.index <= 0}
                aria-label={t("list.previousPage")}
                data-testid="record-pager-prev"
                onClick={() => {
                  const prevId = routePagerState.ids[routePagerState.index - 1];
                  if (prevId) {
                    navigate(`${routePagerState.basePath}/${prevId}`, {
                      state: {
                        pagerIds: routePagerState.ids,
                        pagerIndex: routePagerState.index - 1,
                        pagerBasePath: routePagerState.basePath,
                      },
                    });
                  }
                }}
              >
                <ChevronLeft className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden="true" />
              </Button>
              <span
                className="px-1 font-mono tabular-nums text-muted-foreground"
                data-testid="record-pager-status"
              >
                {t("form.pagerStatus", {
                  current: routePagerState.index + 1,
                  total: routePagerState.ids.length,
                })}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-6 w-6"
                disabled={routePagerState.index >= routePagerState.ids.length - 1}
                aria-label={t("list.nextPage")}
                data-testid="record-pager-next"
                onClick={() => {
                  const nextId = routePagerState.ids[routePagerState.index + 1];
                  if (nextId) {
                    navigate(`${routePagerState.basePath}/${nextId}`, {
                      state: {
                        pagerIds: routePagerState.ids,
                        pagerIndex: routePagerState.index + 1,
                        pagerBasePath: routePagerState.basePath,
                      },
                    });
                  }
                }}
              >
                <ChevronRight className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden="true" />
              </Button>
            </div>
          )}
          {!isCreateMode && loadedRecord && isLedgerImmutable && !reversalStatus?.reversedBy && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="reverse-entry-btn"
              disabled={isSaving}
              onClick={() => setReverseDialogOpen(true)}
            >
              <RotateCcw className="me-1.5 h-4 w-4" aria-hidden="true" />
              <span>{t("records.ledger.reverseEntryBtn")}</span>
            </Button>
          )}
          {!isCreateMode &&
            loadedRecord &&
            !isArchived &&
            conversionRules.map((rule) => (
              <Button
                key={rule.id}
                type="button"
                variant="outline"
                size="sm"
                data-testid={`convert-doc-btn-${rule.name}`}
                disabled={isSaving}
                onClick={() => setActiveConversion({ name: rule.name, label: rule.label })}
              >
                <ArrowRightLeft className="me-1.5 h-4 w-4" aria-hidden="true" />
                <span>{rule.label}</span>
              </Button>
            ))}
          {!isCreateMode && loadedRecord && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="record-send-email-btn"
              disabled={isSaving}
              onClick={() => setSendEmailOpen(true)}
            >
              {t("records.email.sendByEmailBtn")}
            </Button>
          )}
          {!isCreateMode &&
            loadedRecord &&
            model.printTemplates &&
            model.printTemplates.length > 0 && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="record-share-portal-btn"
                  disabled={isSaving}
                  onClick={() => setSharePortalOpen(true)}
                >
                  <Link2 className="me-1.5 h-4 w-4" aria-hidden="true" />
                  <span>{t("records.portal.shareButton")}</span>
                </Button>
                <RecordPrintMenu
                  templates={model.printTemplates}
                  companyId={companyId}
                  appApiName={appApiName}
                  modelApiName={model.apiName}
                  recordId={loadedRecord.id}
                  disabled={isSaving}
                />
              </>
            )}
          {!isCreateMode && loadedRecord && (
            <ActionBar
              actions={model.actions}
              placement="form"
              companyCode={companyCode}
              companyId={companyId}
              appApiName={appApiName}
              modelApiName={model.apiName}
              recordId={loadedRecord.id}
              formValues={watchedValues}
              catalogApps={catalogApps}
              workflows={allWorkflows}
              disabled={isSaving}
              onRefresh={async () => {
                const fresh = await refetchRecord();
                if (fresh) {
                  setLoadedRecord(fresh);
                  reset(recordToFormValues(model, fresh));
                }
                await queryClient.invalidateQueries({
                  queryKey: ["data", companyCode, appApiName, model.apiName, "list"],
                });
              }}
              onHighlightField={(field, message) => {
                setHighlightedFields((prev) => ({
                  ...prev,
                  [field]: message ?? "",
                }));
              }}
            />
          )}
          {!isReadOnly && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!isDirty || isSaving}
                data-testid="discard-btn"
                onClick={handleDiscard}
              >
                <Undo2 className="me-1.5 h-4 w-4" aria-hidden="true" />
                <span>{t("form.discard")}</span>
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={saveDisabled}
                data-testid="save-record-btn"
                onClick={triggerSave}
              >
                <Save className="me-1.5 h-4 w-4" aria-hidden="true" />
                <span>{isSaving ? t("form.saving") : t("form.save")}</span>
              </Button>
              {model.permissions.create && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={saveDisabled}
                  data-testid="save-and-new-btn"
                  onClick={triggerSaveAndNew}
                >
                  <PlusCircle className="me-1.5 h-4 w-4" aria-hidden="true" />
                  <span>{t("form.saveAndNew")}</span>
                </Button>
              )}
            </>
          )}
          {devMode && (
            <Button asChild variant="outline" size="sm" data-testid="edit-in-builder-btn">
              <Link to={`/builder/apps/${appApiName}/models/${model.apiName}`}>
                <Wrench className="me-1.5 h-4 w-4" aria-hidden="true" />
                <span>{t("devMode.editInBuilder")}</span>
              </Link>
            </Button>
          )}
          {!isCreateMode && loadedRecord && (
            <RecordActionsMenu
              actions={model.actions}
              companyCode={companyCode}
              companyId={companyId}
              appApiName={appApiName}
              modelApiName={model.apiName}
              recordId={loadedRecord.id}
              formValues={watchedValues}
              catalogApps={catalogApps}
              canDuplicate={model.permissions.create}
              canDelete={canDelete}
              canRestore={canRestore}
              isSoftDelete={Boolean(model.softDelete)}
              disabled={isSaving}
              isRestoring={restoreMutation.isPending}
              onDuplicate={() => {
                const cloned = recordToFormValues(model, loadedRecord);
                for (const f of model.fields) {
                  if (f.autoSequence) {
                    cloned[f.apiName] = "";
                  }
                }
                for (const wf of allWorkflows) {
                  cloned[wf.fieldApiName] = wf.initialState;
                }
                navigate(`/c/${companyCode}/apps/${appApiName}/${model.apiName}/new`, {
                  state: { duplicateFrom: cloned },
                });
              }}
              onDeleteOrArchive={() => {
                setDeleteError(null);
                setDeleteDialogOpen(true);
              }}
              onRestore={() => restoreMutation.mutate()}
              onRefresh={async () => {
                const fresh = await refetchRecord();
                if (fresh) {
                  setLoadedRecord(fresh);
                  reset(recordToFormValues(model, fresh));
                }
                await queryClient.invalidateQueries({
                  queryKey: ["data", companyCode, appApiName, model.apiName, "list"],
                });
              }}
              onHighlightField={(field, message) => {
                setHighlightedFields((prev) => ({
                  ...prev,
                  [field]: message ?? "",
                }));
              }}
            />
          )}
        </div>
      </div>

      {!isCreateMode && loadedRecord && primaryWorkflow && (
        <WorkflowStatusBar
          workflow={primaryWorkflow}
          model={model}
          record={loadedRecord}
          companyCode={companyCode}
          companyId={companyId}
          appApiName={appApiName}
          isArchived={isArchived}
          onBeforeTransition={(proceed) => {
            if (isDirty) {
              setPendingDirtyAction(() => proceed);
              return false;
            }
            return true;
          }}
          onTransitionSuccess={(updated) => {
            setLoadedRecord(updated);
            reset(recordToFormValues(model, updated));
            setFormDirty(false);
            setBannerError(null);
          }}
          onRefresh={async () => {
            await refetchRecord();
          }}
          onHighlightField={(fieldName, msg) => {
            setHighlightedFields((prev) => ({
              ...prev,
              [fieldName]: msg ?? "",
            }));
          }}
        />
      )}

      {!isCreateMode && loadedRecord && secondaryWorkflows.length > 0 && (
        <SecondaryWorkflowTracksBar
          workflows={secondaryWorkflows}
          model={model}
          record={loadedRecord}
          companyCode={companyCode}
          companyId={companyId}
          appApiName={appApiName}
          isArchived={isArchived}
          onBeforeTransition={(proceed) => {
            if (isDirty) {
              setPendingDirtyAction(() => proceed);
              return false;
            }
            return true;
          }}
          onTransitionSuccess={(updated) => {
            setLoadedRecord(updated);
            reset(recordToFormValues(model, updated));
            setFormDirty(false);
            setBannerError(null);
          }}
          onRefresh={async () => {
            await refetchRecord();
          }}
          onHighlightField={(fieldName, msg) => {
            setHighlightedFields((prev) => ({
              ...prev,
              [fieldName]: msg ?? "",
            }));
          }}
        />
      )}

      {!isCreateMode && loadedRecord && (
        <RecordDocLinksBar
          companyCode={companyCode}
          companyId={companyId}
          appApiName={appApiName}
          modelApiName={model.apiName}
          recordId={loadedRecord.id}
        />
      )}

      {isLedgerImmutable && !isArchived && (
        <div
          role="status"
          data-testid="immutable-ledger-banner"
          className="flex items-center gap-2 rounded-md border border-border bg-muted px-4 py-3 text-sm text-foreground"
        >
          <Lock className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span>{t("records.ledger.immutableBanner")}</span>
        </div>
      )}

      {!isCreateMode &&
        loadedRecord &&
        (reversalStatus?.reversedBy || reversalStatus?.reversalOf) && (
          <div
            role="status"
            data-testid="reversal-link-banner"
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/60 px-4 py-3 text-sm text-foreground"
          >
            <div className="flex items-center gap-2">
              <RotateCcw className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span>
                {reversalStatus.reversedBy
                  ? t("records.ledger.reversedByBanner")
                  : t("records.ledger.reversalOfBanner")}
              </span>
            </div>
            <Link
              to={`${listPath}/${
                reversalStatus.reversedBy
                  ? reversalStatus.reversedBy.reversalRecordId
                  : reversalStatus.reversalOf?.originalRecordId
              }`}
              className="font-medium underline underline-offset-4 hover:text-primary"
              data-testid="reversal-link-anchor"
            >
              {reversalStatus.reversedBy
                ? t("records.ledger.viewReversalLink")
                : t("records.ledger.viewOriginalLink")}
            </Link>
          </div>
        )}

      {isStateLocked && !isArchived && (
        <div
          role="status"
          data-testid="workflow-locked-banner"
          className="flex items-center gap-2 rounded-md border border-border bg-muted px-4 py-3 text-sm text-foreground"
        >
          <Lock className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span>{t("workflows.lockedBanner")}</span>
        </div>
      )}

      {isArchived && (
        <div
          role="status"
          data-testid="archived-record-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted px-4 py-3 text-sm text-foreground"
        >
          <div className="flex items-center gap-2">
            <Archive className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span>{t("records.archivedBanner")}</span>
          </div>
          {canRestore && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={restoreMutation.isPending}
              data-testid="archived-banner-restore-btn"
              onClick={() => restoreMutation.mutate()}
            >
              <ArchiveRestore className="me-1.5 h-4 w-4" aria-hidden="true" />
              <span>
                {restoreMutation.isPending ? t("records.restoring") : t("records.restore")}
              </span>
            </Button>
          )}
        </div>
      )}

      {bannerError && (
        <div
          role="alert"
          data-testid="form-error-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{bannerError}</span>
          </div>
          {notFoundBanner && (
            <Button asChild variant="outline" size="sm">
              <Link to={listPath}>{t("form.backToList")}</Link>
            </Button>
          )}
        </div>
      )}

      {backgroundChangedBanner && (
        <div
          role="status"
          data-testid="background-changed-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted px-4 py-3 text-sm text-foreground"
        >
          <div className="flex items-center gap-2">
            <Info className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{t("form.errors.backgroundChanged")}</span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="bg-reload-btn"
              onClick={() => void handleReloadFromServer()}
            >
              {t("form.actions.reload")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid="bg-keep-editing-btn"
              onClick={() => setBackgroundChangedBanner(false)}
            >
              {t("form.actions.keepEditing")}
            </Button>
          </div>
        </div>
      )}

      <div className="lg:flex lg:items-start lg:gap-5">
        <div className="mx-auto w-full max-w-5xl min-w-0 flex-1 space-y-6">
          {!isCreateMode && initialRecord && (
            <div className="flex flex-wrap items-center justify-end">
              <SmartStatButtonsBar
                companyCode={companyCode}
                companyId={companyId}
                app={appApiName}
                model={model.apiName}
                recordId={initialRecord.id}
                variant="header"
              />
            </div>
          )}
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") {
                e.preventDefault();
              }
            }}
            className={
              resolvedLayout.hasCustomLayout
                ? "space-y-6 rounded-xl border border-border bg-card p-6 shadow-xs"
                : "grid grid-cols-1 gap-5 rounded-xl border border-border bg-card p-6 shadow-xs lg:grid-cols-2"
            }
          >
            {(() => {
              const renderFieldCell = (field: CatalogField): ReactElement | null => {
                const override = dynamicOverrides[field.apiName];
                const condState = fieldConditionsByApiName.get(field.apiName);
                if (
                  uiRuleState.hiddenFields.has(field.apiName) ||
                  override?.hidden === true ||
                  condState?.visible === false ||
                  isHiddenWorkflowField(model, field.apiName)
                ) {
                  return null;
                }
                const effectiveField = applyDynamicOverrideToField(field, override);
                const isFormula = isFormulaField(field);
                const isRelatedMirror = relatedMirrorFields.has(field.apiName);
                const isFieldRequired = effectiveField.required || condState?.required === true;
                const isFieldReadOnly =
                  field.readonly === true ||
                  isFormula ||
                  isRelatedMirror ||
                  isSequenceFieldReadonly(field) ||
                  uiRuleState.readonlyFields.has(field.apiName) ||
                  condState?.readonly === true ||
                  override?.readOnly === true ||
                  isFieldControlledByAnyWorkflow(model, field.apiName);
                const highlightMsg = highlightedFields[field.apiName];
                const isHighlighted = highlightMsg !== undefined;
                const inputId = `field-${field.apiName}`;
                const errorId = `error-${field.apiName}`;
                const fieldErr = errors[field.apiName];
                const errMessage =
                  typeof fieldErr?.message === "string" ? fieldErr.message : undefined;
                const Widget = FIELD_WIDGETS[field.type];
                const layoutSpan = model.formLayout?.fieldSpans?.[field.apiName];
                const { colSpanClass: styleColSpanClass } = getFieldStyleClasses(effectiveField);
                const colSpanClass =
                  layoutSpan === 2
                    ? "md:col-span-2"
                    : layoutSpan === 1
                      ? "md:col-span-1"
                      : styleColSpanClass;

                return (
                  <div
                    key={field.apiName}
                    data-testid={`field-container-${field.apiName}`}
                    className={
                      isHighlighted
                        ? `${colSpanClass} space-y-1.5 rounded-md p-2 -m-2 ring-2 ring-amber-500 bg-amber-50/40 dark:bg-amber-950/20`
                        : `${colSpanClass} space-y-1.5`
                    }
                  >
                    <Label
                      htmlFor={inputId}
                      className="flex items-center gap-1"
                      title={
                        devMode ? `${effectiveField.apiName} (${effectiveField.type})` : undefined
                      }
                    >
                      <span>{effectiveField.label}</span>
                      {isFormula && (
                        <span
                          data-testid={`formula-badge-${effectiveField.apiName}`}
                          title={t("builder.fieldLogic.formulaReadonlyTitle")}
                          className="ms-1 rounded border border-primary/40 bg-primary/5 px-1 font-mono text-[10px] text-primary"
                        >
                          {t("builder.fieldLogic.formulaReadonlyBadge")}
                        </span>
                      )}
                      {isRelatedMirror && (
                        <span
                          data-testid={`related-badge-${effectiveField.apiName}`}
                          title={t("builder.relatedFields.mirrorReadonlyTitle")}
                          className="ms-1 rounded border border-border bg-muted px-1 font-mono text-[10px] text-muted-foreground"
                        >
                          {t("builder.relatedFields.mirrorReadonlyBadge")}
                        </span>
                      )}
                      {isFieldRequired && (
                        <>
                          <Asterisk className="h-3 w-3 text-destructive" aria-hidden="true" />
                          <span className="sr-only">{t("form.requiredMarker")}</span>
                        </>
                      )}
                      {devMode && (
                        <code
                          data-testid={`field-dev-api-${effectiveField.apiName}`}
                          className="ms-1 rounded bg-muted px-1 py-0.5 font-mono text-[10px] text-muted-foreground"
                        >
                          {effectiveField.apiName}
                        </code>
                      )}
                    </Label>

                    <Controller
                      name={field.apiName}
                      control={control}
                      render={({ field: rhfField }) => (
                        <Widget
                          id={inputId}
                          field={effectiveField}
                          value={
                            isFormula
                              ? evaluatedFormRecord[field.apiName] == null
                                ? ""
                                : String(evaluatedFormRecord[field.apiName])
                              : (rhfField.value ?? "")
                          }
                          onChange={(nextVal) => {
                            rhfField.onChange(nextVal);
                            triggerResolveRelated(field.apiName, nextVal);
                            scheduleFieldChange(field.apiName, nextVal);
                          }}
                          onBlur={rhfField.onBlur}
                          disabled={isReadOnly || isSaving || isFieldReadOnly}
                          hasError={Boolean(errMessage)}
                          ariaDescribedBy={errMessage ? errorId : undefined}
                          companyCode={companyCode}
                          companyId={companyId}
                          resolveTargetModel={resolveTargetModel}
                          initialRecord={loadedRecord}
                          dynamicFilter={override?.domain}
                          parentApp={appApiName}
                          parentModel={model.apiName}
                          t={t}
                        />
                      )}
                    />

                    {isHighlighted && highlightMsg.length > 0 && (
                      <p
                        role="status"
                        data-testid={`highlight-${field.apiName}`}
                        className="text-xs font-medium text-amber-700 dark:text-amber-400"
                      >
                        {highlightMsg}
                      </p>
                    )}

                    {errMessage && (
                      <p
                        id={errorId}
                        role="alert"
                        data-testid={`error-${field.apiName}`}
                        className="text-xs text-destructive"
                      >
                        {errMessage}
                      </p>
                    )}
                  </div>
                );
              };

              if (!resolvedLayout.hasCustomLayout) {
                return <>{orderedFields.map((f) => renderFieldCell(f))}</>;
              }

              const currentTab =
                resolvedLayout.tabs.find((tab) => tab.id === activeTabId) ?? resolvedLayout.tabs[0];

              return (
                <>
                  {resolvedLayout.headerFields.length > 0 && (
                    <div
                      data-testid="form-layout-header"
                      className="grid grid-cols-1 gap-5 rounded-lg border border-border bg-card p-6 lg:grid-cols-2"
                    >
                      {resolvedLayout.headerFields.map((f) => renderFieldCell(f))}
                    </div>
                  )}

                  {resolvedLayout.sections.map((sec) => {
                    const isCollapsed = Boolean(collapsedSections[sec.id]);
                    const sectionFields = sec.fields.filter(
                      (f) =>
                        !uiRuleState.hiddenFields.has(f.apiName) &&
                        dynamicOverrides[f.apiName]?.hidden !== true &&
                        fieldConditionsByApiName.get(f.apiName)?.visible !== false &&
                        !isHiddenWorkflowField(model, f.apiName),
                    );
                    if (sectionFields.length === 0) {
                      return null;
                    }
                    return (
                      <section
                        key={sec.id}
                        data-testid={`form-section-${sec.id}`}
                        className="rounded-lg border border-border bg-card"
                      >
                        <button
                          type="button"
                          aria-expanded={!isCollapsed}
                          data-testid={`form-section-toggle-${sec.id}`}
                          onClick={() =>
                            setCollapsedSections((prev) => ({ ...prev, [sec.id]: !isCollapsed }))
                          }
                          className="flex w-full items-center justify-between px-6 py-3.5 text-start font-semibold text-foreground hover:bg-muted/40 focus:outline-none focus:ring-2 focus:ring-ring"
                        >
                          <span>{sec.title}</span>
                          {isCollapsed ? (
                            <ChevronRight
                              className="h-4 w-4 text-muted-foreground rtl:rotate-180"
                              aria-hidden="true"
                            />
                          ) : (
                            <ChevronDown
                              className="h-4 w-4 text-muted-foreground"
                              aria-hidden="true"
                            />
                          )}
                        </button>
                        {!isCollapsed && (
                          <div className="grid grid-cols-1 gap-5 border-t border-border p-6 lg:grid-cols-2">
                            {sec.fields.map((f) => renderFieldCell(f))}
                          </div>
                        )}
                      </section>
                    );
                  })}

                  {resolvedLayout.tabs.length > 0 && currentTab && (
                    <div
                      data-testid="form-layout-tabs"
                      className="rounded-lg border border-border bg-card"
                    >
                      <div
                        role="tablist"
                        aria-label={t("form.layout.tabsLabel")}
                        className="flex flex-wrap gap-1 border-b border-border bg-muted/30 px-4 pt-2"
                      >
                        {resolvedLayout.tabs.map((tab) => {
                          const isActive = tab.id === currentTab.id;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              role="tab"
                              id={`form-tab-${tab.id}`}
                              aria-selected={isActive}
                              aria-controls={`form-tabpanel-${tab.id}`}
                              data-testid={`form-tab-${tab.id}`}
                              onClick={() => setActiveTabId(tab.id)}
                              className={
                                isActive
                                  ? "rounded-t-md border border-b-0 border-border bg-card px-4 py-2 text-sm font-medium text-foreground"
                                  : "rounded-t-md px-4 py-2 text-sm font-medium text-muted-foreground hover:text-foreground"
                              }
                            >
                              {tab.title}
                            </button>
                          );
                        })}
                      </div>
                      {resolvedLayout.tabs.map((tab) => {
                        const isActive = tab.id === currentTab.id;
                        return (
                          <div
                            key={tab.id}
                            role="tabpanel"
                            id={`form-tabpanel-${tab.id}`}
                            aria-labelledby={`form-tab-${tab.id}`}
                            aria-hidden={!isActive}
                            hidden={!isActive}
                            className={
                              isActive ? "grid grid-cols-1 gap-5 p-6 lg:grid-cols-2" : "hidden"
                            }
                          >
                            {tab.fields.map((f) => renderFieldCell(f))}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {resolvedLayout.otherFields.length > 0 && (
                    <section
                      data-testid="form-layout-other"
                      className="rounded-lg border border-border bg-card p-6"
                    >
                      <h2 className="mb-4 text-sm font-semibold text-muted-foreground">
                        {t("form.layout.otherFields")}
                      </h2>
                      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                        {resolvedLayout.otherFields.map((f) => renderFieldCell(f))}
                      </div>
                    </section>
                  )}
                </>
              );
            })()}
          </form>
          {formWidgetViews.length > 0 && (
            <section
              data-testid="form-custom-widgets-section"
              className="space-y-4"
              aria-label={t("customViews.mount.formWidgetsHeading")}
            >
              {formWidgetViews.map((widget) => (
                <div
                  key={widget.apiName}
                  data-testid={`form-widget-${widget.apiName}`}
                  className="space-y-2 rounded-lg border border-border bg-card p-4"
                >
                  <h2 className="text-sm font-semibold text-foreground">{widget.label}</h2>
                  <EmbeddedCustomView
                    appApiName={appApiName}
                    viewName={widget.apiName}
                    companyCode={companyCode}
                    companyId={companyId}
                    recordId={loadedRecord?.id ?? null}
                    record={loadedRecord ? (loadedRecord as Record<string, unknown>) : null}
                    className="flex min-h-[280px] w-full flex-col gap-2"
                  />
                </div>
              ))}
            </section>
          )}
          {!isCreateMode && loadedRecord && devMode && (
            <SystemInfoPanel record={loadedRecord} scope={model.scope} companyCode={companyCode} />
          )}
        </div>

        {!isCreateMode && !isDeleted && loadedRecord && (
          <RecordChatterDrawer
            companyCode={companyCode}
            companyId={companyId}
            appApiName={appApiName}
            modelApiName={model.apiName}
            recordId={loadedRecord.id}
            recordUpdatedAt={loadedRecord.updatedAt ?? ""}
            fields={model.fields}
            activityTypes={model.activityTypes ?? []}
            canUpdate={model.permissions.update}
            isArchived={isArchived}
            isLocked={isStateLocked}
            onBeforeCompleteActivity={(proceed) => {
              if (isDirty) {
                setPendingDirtyAction(() => proceed);
                return false;
              }
              return true;
            }}
            onRecordRefresh={async () => {
              const fresh = await refetchRecord();
              if (fresh) {
                setLoadedRecord(fresh);
                reset(recordToFormValues(model, fresh));
              }
            }}
          />
        )}
      </div>

      {isDirty && !isReadOnly && (
        <div
          role="status"
          data-testid="dirty-save-pill"
          className="fixed bottom-5 start-1/2 z-30 flex -translate-x-1/2 items-center gap-3 rounded-full border border-border bg-popover/95 px-4 py-2 shadow-lg backdrop-blur rtl:translate-x-1/2"
        >
          <span className="text-xs font-medium text-foreground">{t("form.unsavedPillLabel")}</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isSaving}
            onClick={handleDiscard}
            className="h-7 rounded-full px-3 text-xs"
          >
            {t("form.discard")}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={saveDisabled}
            onClick={triggerSave}
            className="h-7 rounded-full px-3 text-xs"
          >
            {isSaving ? t("form.saving") : t("form.save")}
          </Button>
        </div>
      )}

      <DeleteRecordDialog
        open={deleteDialogOpen}
        modelLabel={model.label}
        isDeleting={deleteMutation.isPending}
        isSoftDelete={Boolean(model.softDelete)}
        errorMessage={deleteError}
        onConfirm={() => {
          setDeleteError(null);
          deleteMutation.mutate({ ifMatch: loadedRecord?.updatedAt ?? null });
        }}
        onCancel={() => {
          setDeleteDialogOpen(false);
          setDeleteError(null);
        }}
      />

      <ConflictDialog
        open={conflictKind !== null}
        isPending={updateMutation.isPending || deleteMutation.isPending}
        onReload={() => {
          void handleReloadFromServer();
        }}
        onOverwrite={() => {
          const kind = conflictKind;
          setConflictKind(null);
          if (kind === "delete") {
            deleteMutation.mutate({ ifMatch: null });
          } else {
            submitForm(getValues(), true);
          }
        }}
        onCancel={() => setConflictKind(null)}
      />

      <Dialog
        open={pendingDirtyAction !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingDirtyAction(null);
          }
        }}
      >
        <DialogContent data-testid="unsaved-action-dialog">
          <DialogHeader>
            <DialogTitle>{t("form.unsavedActionDialog.title")}</DialogTitle>
            <DialogDescription>{t("form.unsavedActionDialog.description")}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              data-testid="unsaved-action-save-btn"
              onClick={() => {
                const action = pendingDirtyAction;
                setPendingDirtyAction(null);
                if (action) {
                  pendingAfterSaveRef.current = action;
                  triggerSave();
                }
              }}
            >
              {t("form.unsavedActionDialog.saveFirst")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              data-testid="unsaved-action-discard-btn"
              onClick={() => {
                const action = pendingDirtyAction;
                setPendingDirtyAction(null);
                handleDiscard();
                if (action) {
                  action();
                }
              }}
            >
              {t("form.unsavedActionDialog.discardAndContinue")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={blocker.state === "blocked"}
        onOpenChange={(open) => {
          if (!open && blocker.state === "blocked") {
            blocker.reset();
          }
        }}
      >
        <DialogContent data-testid="unsaved-blocker-dialog">
          <DialogHeader>
            <DialogTitle>{t("form.unsavedDialog.title")}</DialogTitle>
            <DialogDescription>{t("form.unsavedDialog.description")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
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
                  setFormDirty(false);
                  blocker.proceed();
                }
              }}
            >
              {t("form.actions.leave")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {!isCreateMode && loadedRecord && model.printTemplates && model.printTemplates.length > 0 && (
        <SharePortalLinkDialog
          open={sharePortalOpen}
          onOpenChange={setSharePortalOpen}
          companyId={companyId}
          appApiName={appApiName}
          modelApiName={model.apiName}
          recordId={loadedRecord.id}
          templates={model.printTemplates}
        />
      )}

      {!isCreateMode && loadedRecord && (
        <SendByEmailDialog
          open={sendEmailOpen}
          onOpenChange={setSendEmailOpen}
          companyId={companyId}
          appApiName={appApiName}
          modelApiName={model.apiName}
          recordId={loadedRecord.id}
          onSent={() => {
            void refetchRecord();
          }}
        />
      )}

      {!isCreateMode && loadedRecord && ledgerEnabled && (
        <ReverseEntryDialog
          open={reverseDialogOpen}
          onOpenChange={setReverseDialogOpen}
          companyId={companyId}
          appApiName={appApiName}
          modelApiName={model.apiName}
          recordId={loadedRecord.id}
          onReversed={(reversalRecordId) => {
            void reversalStatusQuery.refetch();
            navigate(`${listPath}/${reversalRecordId}`);
          }}
        />
      )}

      {!isCreateMode && loadedRecord && activeConversion && (
        <ConvertDocumentDialog
          open={true}
          onOpenChange={(next) => {
            if (!next) {
              setActiveConversion(null);
            }
          }}
          companyId={companyId}
          appApiName={appApiName}
          modelApiName={model.apiName}
          recordId={loadedRecord.id}
          ruleName={activeConversion.name}
          ruleLabel={activeConversion.label}
          onConverted={(result) => {
            void queryClient.invalidateQueries({
              queryKey: [
                "data",
                companyCode,
                appApiName,
                model.apiName,
                loadedRecord.id,
                "doc-links",
              ],
            });
            setActiveConversion(null);
            navigate(
              `/c/${companyCode}/apps/${result.targetAppApiName}/${result.targetModelApiName}/${result.targetRecordId}`,
            );
          }}
        />
      )}
    </div>
  );
}
