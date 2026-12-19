import {
  type CatalogField,
  type CatalogModel,
  type DataRecord,
  type DynamicFieldOverride,
  validateUuid,
} from "@erp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Asterisk,
  ChevronDown,
  ChevronRight,
  Info,
  Lock,
  PlusCircle,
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
import { RecordPrintMenu } from "@/features/records/RecordPrintMenu";
import { SystemInfoPanel } from "@/features/records/SystemInfoPanel";
import { WorkflowStatusBar } from "@/features/records/WorkflowStatusBar";
import { isRecordArchived, isRecordFormReadOnly } from "@/features/records/history-helpers";
import { evaluateFormUiRules } from "@/features/records/ui-rules";
import {
  applyDynamicOverrideToField,
  mergeDynamicFieldOverrides,
} from "@/features/records/dynamic-overrides";
import { isProtectedWorkflowField, isRecordStateLocked } from "@/features/records/workflow-helpers";
import { useUnsavedChanges } from "@/features/records/UnsavedChangesContext";
import { clearCatalogEtagCache } from "@/lib/api/catalog";
import { triggerFieldChange, triggerOnLoad } from "@/lib/api/actions";
import {
  createRecord,
  deleteRecord,
  fetchRecord,
  restoreRecord,
  updateRecord,
} from "@/lib/api/data";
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
      model={foundModel}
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
  model: CatalogModel;
  catalogApps: ReadonlyArray<{ apiName: string; models: CatalogModel[] }>;
  recordId: string | null;
  refetchCatalog: () => Promise<void>;
}

function RecordFormLoader({
  companyCode,
  companyId,
  appApiName,
  model,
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
      companyCode={companyCode}
      companyId={companyId}
      appApiName={appApiName}
      model={model}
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
  model: CatalogModel;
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
  model,
  catalogApps,
  initialRecord,
  latestFetchedRecord,
  refetchRecord,
  refetchCatalog,
}: RecordFormEditorProps): ReactElement {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { setFormDirty, isGuardBypassed } = useUnsavedChanges();
  const { devMode } = useDeveloperMode();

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
  const isArchived = isRecordArchived(loadedRecord);
  const isStateLocked = !isCreateMode && isRecordStateLocked(model.workflow, loadedRecord);
  const isReadOnly =
    isRecordFormReadOnly({
      isCreateMode,
      canUpdate: model.permissions.update,
      archived: isArchived,
    }) || isStateLocked;
  const canDelete = !isCreateMode && model.permissions.delete && !isArchived && !isStateLocked;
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

  const initialFormValues = useMemo(() => {
    const base = recordToFormValues(model, loadedRecord);
    if (isCreateMode) {
      const routeState = location.state as { duplicateFrom?: Record<string, string> } | null;
      if (routeState?.duplicateFrom && typeof routeState.duplicateFrom === "object") {
        Object.assign(base, routeState.duplicateFrom);
      }
      if (model.workflow) {
        base[model.workflow.fieldApiName] = model.workflow.initialState;
      }
    }
    return base;
  }, [model, loadedRecord, isCreateMode, location.state]);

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
    if (latestFetchedRecord.updatedAt === loadedRecord.updatedAt) {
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
        reset(recordToFormValues(model, null));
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
    onSuccess: () => {
      toast.success(model.softDelete ? t("records.archivedToast") : t("form.deletedToast"));
      allowNavigationRef.current = true;
      setFormDirty(false);
      setDeleteDialogOpen(false);
      setConflictKind(null);
      void queryClient.invalidateQueries({
        queryKey: ["data", companyCode, appApiName, model.apiName],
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
          model.fields.filter((f) => f.readonly === true).map((f) => f.apiName),
        );
        const rawPayload = formValuesToCreatePayload(model, values);
        const payload = Object.fromEntries(
          Object.entries(rawPayload).filter(([key]) => !readonlySet.has(key)),
        );
        createMutation.mutate(payload);
        return;
      }

      const readonlySet = new Set(
        model.fields.filter((f) => f.readonly === true).map((f) => f.apiName),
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

  // Ctrl/Cmd+S keyboard shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (!isReadOnly && (isCreateMode || isDirty)) {
          triggerSave();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isReadOnly, isCreateMode, isDirty, triggerSave]);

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

  const pageTitle = isCreateMode
    ? t("form.createTitle", { model: model.label })
    : isReadOnly
      ? t("form.viewTitle", { model: model.label })
      : t("form.editTitle", { model: model.label });

  return (
    <div className="space-y-6">
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-border bg-background/95 py-3 backdrop-blur">
        <div className="flex flex-wrap items-center gap-2.5">
          <Button asChild variant="ghost" size="sm" data-testid="back-to-list-btn">
            <Link to={listPath}>
              <ArrowLeft className="me-1.5 h-4 w-4" aria-hidden="true" />
              <span>{t("form.backToList")}</span>
            </Link>
          </Button>
          <h1 className="text-xl font-semibold tracking-tight">{pageTitle}</h1>
          {isReadOnly && (
            <Badge variant="secondary" data-testid="read-only-badge">
              {t("form.readOnlyBadge")}
            </Badge>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isCreateMode &&
            loadedRecord &&
            model.printTemplates &&
            model.printTemplates.length > 0 && (
              <RecordPrintMenu
                templates={model.printTemplates}
                companyId={companyId}
                appApiName={appApiName}
                modelApiName={model.apiName}
                recordId={loadedRecord.id}
                disabled={isSaving}
              />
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
              {isCreateMode && (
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
                if (model.workflow) {
                  cloned[model.workflow.fieldApiName] = model.workflow.initialState;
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

      {!isCreateMode && loadedRecord && model.workflow && (
        <WorkflowStatusBar
          workflow={model.workflow}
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
            ? "space-y-6"
            : "grid grid-cols-1 gap-5 rounded-lg border border-border bg-card p-6 lg:grid-cols-2"
        }
      >
        {(() => {
          const renderFieldCell = (field: CatalogField): ReactElement | null => {
            const override = dynamicOverrides[field.apiName];
            if (uiRuleState.hiddenFields.has(field.apiName) || override?.hidden === true) {
              return null;
            }
            const effectiveField = applyDynamicOverrideToField(field, override);
            const isFieldReadOnly =
              field.readonly === true ||
              uiRuleState.readonlyFields.has(field.apiName) ||
              override?.readOnly === true ||
              isProtectedWorkflowField(model.workflow, field.apiName, isCreateMode);
            const highlightMsg = highlightedFields[field.apiName];
            const isHighlighted = highlightMsg !== undefined;
            const inputId = `field-${field.apiName}`;
            const errorId = `error-${field.apiName}`;
            const fieldErr = errors[field.apiName];
            const errMessage = typeof fieldErr?.message === "string" ? fieldErr.message : undefined;
            const Widget = FIELD_WIDGETS[field.type];
            const { colSpanClass } = getFieldStyleClasses(effectiveField);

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
                  title={devMode ? `${effectiveField.apiName} (${effectiveField.type})` : undefined}
                >
                  <span>{effectiveField.label}</span>
                  {effectiveField.required && (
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
                      value={rhfField.value ?? ""}
                      onChange={(nextVal) => {
                        rhfField.onChange(nextVal);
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
                  (f) => !uiRuleState.hiddenFields.has(f.apiName),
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
                          className="h-4 w-4 text-muted-foreground"
                          aria-hidden="true"
                        />
                      ) : (
                        <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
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
                  <div
                    role="tabpanel"
                    id={`form-tabpanel-${currentTab.id}`}
                    aria-labelledby={`form-tab-${currentTab.id}`}
                    className="grid grid-cols-1 gap-5 p-6 lg:grid-cols-2"
                  >
                    {currentTab.fields.map((f) => renderFieldCell(f))}
                  </div>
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

      {!isCreateMode && loadedRecord && (
        <>
          {devMode && (
            <SystemInfoPanel record={loadedRecord} scope={model.scope} companyCode={companyCode} />
          )}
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
        </>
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
    </div>
  );
}
