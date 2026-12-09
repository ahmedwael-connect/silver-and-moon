import {
  ACTION_FORM_LOCATIONS,
  ACTION_PERMISSIONS,
  ACTION_PLACEMENTS,
  ACTION_VARIANTS,
  type ActionDto,
  type ActionFormLocation,
  type ActionPermission,
  type ActionPlacement,
  type ActionVariant,
  API_NAME_PATTERN,
  type FieldDto,
} from "@erp/shared";
import { useQuery } from "@tanstack/react-query";
import { type FormEvent, type ReactElement, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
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
import { slugifyApiName } from "@/features/builder/slugify";
import { createAction, updateAction } from "@/lib/api/actions";
import { listScripts } from "@/lib/api/scripts";
import { ApiError } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";
import {
  type ActionFormValues,
  buildActionPayload,
  buildUpdateActionPayload,
  formatOptionLabel,
  validateExpressionLive,
} from "./automation-helpers";
import { ExpressionInput } from "./ExpressionInput";

export interface ActionEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  appId: string;
  modelId: string;
  fields: ReadonlyArray<FieldDto>;
  action: ActionDto | null;
  onSaved: () => void;
}

function emptyActionForm(): ActionFormValues {
  return {
    name: "",
    label: "",
    scriptId: "",
    placement: "form",
    formLocation: "bar",
    variant: "default",
    requiredPermission: "update",
    allowedRolesText: "",
    visibilityExpr: "",
    confirmTitle: "",
    confirmMessage: "",
    position: 0,
    enabled: true,
  };
}

function actionToFormValues(action: ActionDto): ActionFormValues {
  return {
    name: action.name,
    label: action.label,
    scriptId: action.scriptId,
    placement: action.placement,
    formLocation: action.formLocation ?? "bar",
    variant: action.variant,
    requiredPermission: action.requiredPermission,
    allowedRolesText: action.allowedRoles.join(", "),
    visibilityExpr: action.visibilityExpr ?? "",
    confirmTitle: action.confirmTitle ?? "",
    confirmMessage: action.confirmMessage ?? "",
    position: action.position,
    enabled: action.enabled,
  };
}

export function ActionEditorDialog({
  open,
  onOpenChange,
  appId,
  modelId,
  fields,
  action,
  onSaved,
}: ActionEditorDialogProps): ReactElement {
  const { t } = useTranslation();
  const isEditing = action !== null;

  const [values, setValues] = useState<ActionFormValues>(() => emptyActionForm());
  const [nameTouched, setNameTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const scriptsQuery = useQuery({
    queryKey: queryKeys.meta.scripts({ appId, trigger: "action" }),
    queryFn: ({ signal }) =>
      listScripts({ appId, trigger: "action", limit: 100, offset: 0 }, signal),
    enabled: open,
  });

  const actionScripts = scriptsQuery.data?.data ?? [];

  useEffect(() => {
    if (open) {
      setValues(action ? actionToFormValues(action) : emptyActionForm());
      setNameTouched(action !== null);
      setServerError(null);
    }
  }, [open, action]);

  useEffect(() => {
    if (open && !isEditing && !values.scriptId && actionScripts.length > 0) {
      const firstScript = actionScripts[0];
      if (firstScript) {
        setValues((prev) => ({ ...prev, scriptId: firstScript.id }));
      }
    }
  }, [open, isEditing, values.scriptId, actionScripts]);

  const fieldChips = fields.map((f) => ({ apiName: f.apiName, label: f.label }));

  const handleLabelChange = (label: string): void => {
    setValues((prev) => ({
      ...prev,
      label,
      ...(nameTouched || isEditing ? {} : { name: slugifyApiName(label, "field") }),
    }));
  };

  const handleSubmit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setServerError(null);

    if (!values.label.trim()) {
      setServerError(t("builder.actions.errors.labelRequired"));
      return;
    }
    if (!isEditing && !API_NAME_PATTERN.test(values.name.trim())) {
      setServerError(t("builder.actions.errors.nameInvalid"));
      return;
    }
    if (!values.scriptId) {
      setServerError(t("builder.actions.errors.scriptRequired"));
      return;
    }
    if (values.visibilityExpr.trim().length > 0) {
      const check = validateExpressionLive(values.visibilityExpr);
      if (!check.ok) {
        setServerError(check.error);
        return;
      }
    }

    setSubmitting(true);
    try {
      if (action) {
        await updateAction(action.id, buildUpdateActionPayload(action.revision, values));
        toast.success(t("builder.actions.updatedToast"));
      } else {
        await createAction(buildActionPayload(appId, modelId, values));
        toast.success(t("builder.actions.createdToast"));
      }
      onSaved();
      onOpenChange(false);
    } catch (err) {
      if (err instanceof ApiError) {
        setServerError(err.message);
      } else {
        setServerError(t("common.unexpectedError"));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-xl"
        data-testid="action-editor-dialog"
      >
        <DialogHeader>
          <DialogTitle>
            {isEditing ? t("builder.actions.editTitle") : t("builder.actions.createTitle")}
          </DialogTitle>
          <DialogDescription>{t("builder.actions.dialogDesc")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {serverError && (
            <div
              role="alert"
              className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {serverError}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="action-label">{t("builder.actions.fields.label")}</Label>
              <Input
                id="action-label"
                data-testid="action-label-input"
                value={values.label}
                onChange={(e) => handleLabelChange(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="action-name">{t("builder.actions.fields.name")}</Label>
              <Input
                id="action-name"
                dir="ltr"
                className="font-mono"
                data-testid="action-name-input"
                value={values.name}
                disabled={isEditing}
                onChange={(e) => {
                  setNameTouched(true);
                  setValues((prev) => ({ ...prev, name: e.target.value }));
                }}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="action-script">{t("builder.actions.fields.script")}</Label>
            <select
              id="action-script"
              data-testid="action-script-select"
              value={values.scriptId}
              onChange={(e) => setValues((prev) => ({ ...prev, scriptId: e.target.value }))}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">{t("builder.actions.selectScriptPlaceholder")}</option>
              {actionScripts.map((s) => (
                <option key={s.id} value={s.id}>
                  {formatOptionLabel(s.label, s.name)}
                </option>
              ))}
            </select>
            {actionScripts.length === 0 && !scriptsQuery.isPending && (
              <p className="text-xs text-muted-foreground">
                {t("builder.actions.noActionScripts")}
              </p>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="action-placement">{t("builder.actions.fields.placement")}</Label>
              <select
                id="action-placement"
                data-testid="action-placement-select"
                value={values.placement}
                onChange={(e) =>
                  setValues((prev) => ({ ...prev, placement: e.target.value as ActionPlacement }))
                }
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {ACTION_PLACEMENTS.map((p) => (
                  <option key={p} value={p}>
                    {t(`builder.actions.placements.${p}`)}
                  </option>
                ))}
              </select>
            </div>

            {values.placement !== "list" && (
              <div className="space-y-1.5">
                <Label htmlFor="action-form-location">
                  {t("builder.actions.fields.formLocation")}
                </Label>
                <select
                  id="action-form-location"
                  data-testid="action-form-location-select"
                  value={values.formLocation}
                  onChange={(e) =>
                    setValues((prev) => ({
                      ...prev,
                      formLocation: e.target.value as ActionFormLocation,
                    }))
                  }
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {ACTION_FORM_LOCATIONS.map((loc) => (
                    <option key={loc} value={loc}>
                      {t(`builder.actions.formLocations.${loc}`)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="action-variant">{t("builder.actions.fields.variant")}</Label>
              <select
                id="action-variant"
                data-testid="action-variant-select"
                value={values.variant}
                onChange={(e) =>
                  setValues((prev) => ({ ...prev, variant: e.target.value as ActionVariant }))
                }
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {ACTION_VARIANTS.map((v) => (
                  <option key={v} value={v}>
                    {t(`builder.actions.variants.${v}`)}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="action-permission">{t("builder.actions.fields.permission")}</Label>
              <select
                id="action-permission"
                data-testid="action-permission-select"
                value={values.requiredPermission}
                onChange={(e) =>
                  setValues((prev) => ({
                    ...prev,
                    requiredPermission: e.target.value as ActionPermission,
                  }))
                }
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {ACTION_PERMISSIONS.map((perm) => (
                  <option key={perm} value={perm}>
                    {t(`builder.actions.permissions.${perm}`)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="action-roles">{t("builder.actions.fields.allowedRoles")}</Label>
              <Input
                id="action-roles"
                dir="ltr"
                data-testid="action-roles-input"
                placeholder={t("builder.actions.allowedRolesPlaceholder")}
                value={values.allowedRolesText}
                onChange={(e) =>
                  setValues((prev) => ({ ...prev, allowedRolesText: e.target.value }))
                }
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="action-position">{t("builder.actions.fields.position")}</Label>
              <Input
                id="action-position"
                type="number"
                min={0}
                dir="ltr"
                data-testid="action-position-input"
                value={values.position}
                onChange={(e) =>
                  setValues((prev) => ({
                    ...prev,
                    position: Number.parseInt(e.target.value || "0", 10) || 0,
                  }))
                }
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="action-visibility">{t("builder.actions.fields.visibilityExpr")}</Label>
            <ExpressionInput
              id="action-visibility"
              dataTestId="action-visibility-input"
              value={values.visibilityExpr}
              onChange={(visibilityExpr) => setValues((prev) => ({ ...prev, visibilityExpr }))}
              fields={fieldChips}
              placeholder={t("builder.actions.visibilityPlaceholder")}
              allowEmpty
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="action-confirm-title">
                {t("builder.actions.fields.confirmTitle")}
              </Label>
              <Input
                id="action-confirm-title"
                data-testid="action-confirm-title-input"
                value={values.confirmTitle}
                onChange={(e) => setValues((prev) => ({ ...prev, confirmTitle: e.target.value }))}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="action-confirm-msg">
                {t("builder.actions.fields.confirmMessage")}
              </Label>
              <Input
                id="action-confirm-msg"
                data-testid="action-confirm-msg-input"
                value={values.confirmMessage}
                onChange={(e) => setValues((prev) => ({ ...prev, confirmMessage: e.target.value }))}
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              data-testid="action-enabled-checkbox"
              checked={values.enabled}
              onChange={(e) => setValues((prev) => ({ ...prev, enabled: e.target.checked }))}
              className="h-4 w-4 rounded border-input"
            />
            <span>{t("builder.actions.fields.enabled")}</span>
          </label>

          <DialogFooter className="gap-2 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={submitting} data-testid="action-save-btn">
              {submitting ? t("common.saving") : t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
