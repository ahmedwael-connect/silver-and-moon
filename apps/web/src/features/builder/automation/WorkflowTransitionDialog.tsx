import {
  ACTION_VARIANTS,
  type ActionVariant,
  type FieldDto,
  type ScriptDto,
  type WorkflowTransition,
} from "@erp/shared";
import { type FormEvent, type ReactElement, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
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
import {
  validateWorkflowTransitionForm,
  type WorkflowTransitionFormErrors,
} from "@/features/records/workflow-helpers";
import { ExpressionInput } from "./ExpressionInput";

export interface WorkflowTransitionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  options: ReadonlyArray<{ value: string; label: string }>;
  fields: ReadonlyArray<FieldDto>;
  actionScripts: ReadonlyArray<ScriptDto>;
  existingNames: readonly string[];
  editingTransition: WorkflowTransition | null;
  onSave: (transition: WorkflowTransition) => void;
}

const NO_SCRIPT_VALUE = "__none__";
const SELECT_CLASS =
  "flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

export function WorkflowTransitionDialog({
  open,
  onOpenChange,
  options,
  fields,
  actionScripts,
  existingNames,
  editingTransition,
  onSave,
}: WorkflowTransitionDialogProps): ReactElement {
  const { t } = useTranslation();

  const [name, setName] = useState("");
  const [label, setLabel] = useState("");
  const [fromStates, setFromStates] = useState<string[]>([]);
  const [toState, setToState] = useState("");
  const [variant, setVariant] = useState<ActionVariant>("default");
  const [allowedRolesText, setAllowedRolesText] = useState("");
  const [guardExpr, setGuardExpr] = useState("");
  const [confirmTitle, setConfirmTitle] = useState("");
  const [confirmMessage, setConfirmMessage] = useState("");
  const [scriptId, setScriptId] = useState<string>(NO_SCRIPT_VALUE);
  const [errors, setErrors] = useState<WorkflowTransitionFormErrors>({});

  useEffect(() => {
    if (!open) return;
    if (editingTransition) {
      setName(editingTransition.name);
      setLabel(editingTransition.label);
      setFromStates([...editingTransition.fromStates]);
      setToState(editingTransition.toState);
      setVariant(editingTransition.variant ?? "default");
      setAllowedRolesText((editingTransition.allowedRoles ?? []).join(", "));
      setGuardExpr(editingTransition.guardExpr ?? "");
      setConfirmTitle(editingTransition.confirmTitle ?? "");
      setConfirmMessage(editingTransition.confirmMessage ?? "");
      setScriptId(editingTransition.scriptId ?? NO_SCRIPT_VALUE);
    } else {
      setName("");
      setLabel("");
      setFromStates(options[0] ? [options[0].value] : []);
      setToState(options[1]?.value ?? options[0]?.value ?? "");
      setVariant("default");
      setAllowedRolesText("");
      setGuardExpr("");
      setConfirmTitle("");
      setConfirmMessage("");
      setScriptId(NO_SCRIPT_VALUE);
    }
    setErrors({});
  }, [open, editingTransition, options]);

  const toggleFromState = (value: string, checked: boolean): void => {
    setFromStates((prev) => {
      if (checked) {
        return prev.includes(value) ? prev : [...prev, value];
      }
      return prev.filter((item) => item !== value);
    });
  };

  const handleSubmit = (e: FormEvent): void => {
    e.preventDefault();
    const validation = validateWorkflowTransitionForm(
      { name, label, fromStates, toState, guardExpr },
      existingNames,
      editingTransition?.name ?? null,
    );
    if (Object.keys(validation).length > 0) {
      setErrors(validation);
      return;
    }

    const parsedRoles = allowedRolesText
      .split(",")
      .map((r) => r.trim())
      .filter((r) => r.length > 0);

    onSave({
      name: name.trim(),
      label: label.trim(),
      fromStates,
      toState,
      variant,
      allowedRoles: parsedRoles,
      guardExpr: guardExpr.trim() || null,
      confirmTitle: confirmTitle.trim() || null,
      confirmMessage: confirmMessage.trim() || null,
      scriptId: scriptId === NO_SCRIPT_VALUE ? null : scriptId,
    });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-xl"
        data-testid="workflow-transition-dialog"
      >
        <DialogHeader>
          <DialogTitle>
            {editingTransition
              ? t("builder.workflows.editTransitionTitle")
              : t("builder.workflows.addTransitionTitle")}
          </DialogTitle>
          <DialogDescription>{t("builder.workflows.transitionDialogDesc")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="wf-tr-name">{t("builder.workflows.transitionName")}</Label>
              <Input
                id="wf-tr-name"
                value={name}
                className="font-mono"
                data-testid="wf-tr-name-input"
                onChange={(e) => setName(e.target.value)}
              />
              {errors.name && (
                <p role="alert" className="text-xs text-destructive">
                  {errors.name === "duplicateName"
                    ? t("builder.workflows.errors.duplicateTransition")
                    : t("builder.workflows.errors.invalidName")}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="wf-tr-label">{t("builder.workflows.transitionLabel")}</Label>
              <Input
                id="wf-tr-label"
                value={label}
                data-testid="wf-tr-label-input"
                onChange={(e) => setLabel(e.target.value)}
              />
              {errors.label && (
                <p role="alert" className="text-xs text-destructive">
                  {t("builder.workflows.errors.required")}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <Label>{t("builder.workflows.fromStates")}</Label>
            <div className="flex flex-wrap gap-3 rounded-md border border-border p-3">
              {options.map((opt) => {
                const checked = fromStates.includes(opt.value);
                return (
                  <label key={opt.value} className="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={checked}
                      className="h-4 w-4 rounded border-input accent-primary"
                      data-testid={`wf-tr-from-${opt.value}`}
                      onChange={(e) => toggleFromState(opt.value, e.target.checked)}
                    />
                    <span>{opt.label}</span>
                  </label>
                );
              })}
            </div>
            {errors.fromStates && (
              <p role="alert" className="text-xs text-destructive">
                {t("builder.workflows.errors.fromStatesRequired")}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="wf-tr-to">{t("builder.workflows.toState")}</Label>
              <select
                id="wf-tr-to"
                value={toState}
                className={SELECT_CLASS}
                data-testid="wf-tr-to-select"
                onChange={(e) => setToState(e.target.value)}
              >
                {options.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              {errors.toState && (
                <p role="alert" className="text-xs text-destructive">
                  {t("builder.workflows.errors.required")}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="wf-tr-variant">{t("builder.workflows.variant")}</Label>
              <select
                id="wf-tr-variant"
                value={variant}
                className={SELECT_CLASS}
                data-testid="wf-tr-variant-select"
                onChange={(e) => setVariant(e.target.value as ActionVariant)}
              >
                {ACTION_VARIANTS.map((v) => (
                  <option key={v} value={v}>
                    {t(`builder.actions.variants.${v}`)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="wf-tr-guard">{t("builder.workflows.guardExpr")}</Label>
            <ExpressionInput
              id="wf-tr-guard"
              value={guardExpr}
              onChange={setGuardExpr}
              fields={fields}
              placeholder={t("builder.workflows.guardPlaceholder")}
              allowEmpty
              dataTestId="wf-tr-guard-input"
              externalError={errors.guardExpr ?? null}
            />
            <p className="text-xs text-muted-foreground">{t("builder.workflows.guardHelp")}</p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="wf-tr-roles">{t("builder.workflows.allowedRoles")}</Label>
              <Input
                id="wf-tr-roles"
                value={allowedRolesText}
                placeholder={t("builder.workflows.allowedRolesPlaceholder")}
                data-testid="wf-tr-roles-input"
                onChange={(e) => setAllowedRolesText(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="wf-tr-script">{t("builder.workflows.script")}</Label>
              <select
                id="wf-tr-script"
                value={scriptId}
                className={SELECT_CLASS}
                data-testid="wf-tr-script-select"
                onChange={(e) => setScriptId(e.target.value)}
              >
                <option value={NO_SCRIPT_VALUE}>{t("builder.workflows.noScript")}</option>
                {actionScripts.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="wf-tr-confirm-title">{t("builder.workflows.confirmTitle")}</Label>
              <Input
                id="wf-tr-confirm-title"
                value={confirmTitle}
                data-testid="wf-tr-confirm-title-input"
                onChange={(e) => setConfirmTitle(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="wf-tr-confirm-msg">{t("builder.workflows.confirmMessage")}</Label>
              <Input
                id="wf-tr-confirm-msg"
                value={confirmMessage}
                data-testid="wf-tr-confirm-msg-input"
                onChange={(e) => setConfirmMessage(e.target.value)}
              />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:justify-end">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" data-testid="wf-tr-save-btn">
              {t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
