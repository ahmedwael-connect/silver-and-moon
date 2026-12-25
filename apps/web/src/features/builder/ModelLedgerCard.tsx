import type {
  LedgerMode,
  LedgerSwapPair,
  ModelLedgerConfig,
  ModelWithFieldsDto,
} from "@erp/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Lock, Plus, Trash2 } from "lucide-react";
import { type FormEvent, type ReactElement, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { clearCatalogEtagCache } from "@/lib/api/catalog";
import { updateModelSettings } from "@/lib/api/meta";
import { queryKeys } from "@/lib/query-keys";

export interface ModelLedgerCardProps {
  model: ModelWithFieldsDto;
  disabled?: boolean;
}

function parseCsvList(raw: string): string[] {
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function initialConfigFromModel(model: ModelWithFieldsDto): ModelLedgerConfig | null {
  return model.settings?.ledgerConfig ?? null;
}

function formatFieldOption(field: { label: string; apiName: string }): string {
  return `${field.label} (${field.apiName})`;
}

export function ModelLedgerCard({ model, disabled = false }: ModelLedgerCardProps): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const existing = initialConfigFromModel(model);

  const [enabled, setEnabled] = useState(Boolean(existing?.enabled));
  const [mode, setMode] = useState<LedgerMode>(existing?.mode ?? "when_posted");
  const [stateField, setStateField] = useState(existing?.stateField ?? "");
  const [postedStatesText, setPostedStatesText] = useState(
    existing?.postedStates?.length ? existing.postedStates.join(", ") : "posted",
  );
  const [dateField, setDateField] = useState(existing?.dateField ?? "");
  const [negateFieldsText, setNegateFieldsText] = useState(
    existing?.negateFields?.join(", ") ?? "",
  );
  const [lineO2mField, setLineO2mField] = useState(existing?.lineO2mField ?? "");
  const [lineSwapPairs, setLineSwapPairs] = useState<LedgerSwapPair[]>(
    existing?.lineSwapPairs ?? [],
  );
  const [balanceCheckEnabled, setBalanceCheckEnabled] = useState(Boolean(existing?.balanceCheck));
  const [balanceO2mField, setBalanceO2mField] = useState(existing?.balanceCheck?.o2mField ?? "");
  const [balanceDebitField, setBalanceDebitField] = useState(
    existing?.balanceCheck?.debitField ?? "debit",
  );
  const [balanceCreditField, setBalanceCreditField] = useState(
    existing?.balanceCheck?.creditField ?? "credit",
  );
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    const cfg = model.settings?.ledgerConfig ?? null;
    setEnabled(Boolean(cfg?.enabled));
    setMode(cfg?.mode ?? "when_posted");
    setStateField(cfg?.stateField ?? "");
    setPostedStatesText(cfg?.postedStates?.length ? cfg.postedStates.join(", ") : "posted");
    setDateField(cfg?.dateField ?? "");
    setNegateFieldsText(cfg?.negateFields?.join(", ") ?? "");
    setLineO2mField(cfg?.lineO2mField ?? "");
    setLineSwapPairs(cfg?.lineSwapPairs ?? []);
    setBalanceCheckEnabled(Boolean(cfg?.balanceCheck));
    setBalanceO2mField(cfg?.balanceCheck?.o2mField ?? "");
    setBalanceDebitField(cfg?.balanceCheck?.debitField ?? "debit");
    setBalanceCreditField(cfg?.balanceCheck?.creditField ?? "credit");
    setFormError(null);
  }, [model.id, model.revision, model.settings?.ledgerConfig]);

  const stateCandidateFields = useMemo(
    () => model.fields.filter((f) => f.type === "select" || f.type === "text"),
    [model.fields],
  );
  const dateCandidateFields = useMemo(
    () => model.fields.filter((f) => f.type === "date" || f.type === "datetime"),
    [model.fields],
  );
  const o2mFields = useMemo(
    () => model.fields.filter((f) => f.type === "one_to_many"),
    [model.fields],
  );
  const numericFields = useMemo(
    () => model.fields.filter((f) => f.type === "decimal" || f.type === "number"),
    [model.fields],
  );

  const saveMutation = useMutation({
    mutationFn: (ledgerConfig: ModelLedgerConfig) =>
      updateModelSettings(model.id, {
        baseRevision: model.revision,
        ledgerConfig,
      }),
    onSuccess: () => {
      clearCatalogEtagCache();
      void queryClient.invalidateQueries({ queryKey: queryKeys.meta.model(model.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.meta.overview() });
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      setFormError(null);
      toast.success(t("builder.ledger.savedToast"));
    },
    onError: (err) => {
      setFormError(err instanceof Error ? err.message : t("builder.ledger.saveError"));
    },
  });

  function handleAddSwapPair(): void {
    setLineSwapPairs((prev) => [...prev, { fieldA: "", fieldB: "" }]);
  }

  function handleUpdateSwapPair(index: number, key: "fieldA" | "fieldB", value: string): void {
    setLineSwapPairs((prev) =>
      prev.map((row, i) => (i === index ? { ...row, [key]: value } : row)),
    );
  }

  function handleRemoveSwapPair(index: number): void {
    setLineSwapPairs((prev) => prev.filter((_, i) => i !== index));
  }

  function handleSubmit(event: FormEvent): void {
    event.preventDefault();
    setFormError(null);

    const postedStates = parseCsvList(postedStatesText);
    const negateFields = parseCsvList(negateFieldsText);
    const cleanedSwapPairs = lineSwapPairs
      .map((row) => ({ fieldA: row.fieldA.trim(), fieldB: row.fieldB.trim() }))
      .filter((row) => row.fieldA.length > 0 && row.fieldB.length > 0);

    if (enabled && mode === "when_posted" && !stateField.trim()) {
      setFormError(t("builder.ledger.errors.stateFieldRequired"));
      return;
    }

    if (enabled && balanceCheckEnabled) {
      if (!balanceO2mField.trim() || !balanceDebitField.trim() || !balanceCreditField.trim()) {
        setFormError(t("builder.ledger.errors.balanceCheckIncomplete"));
        return;
      }
    }

    const ledgerConfig: ModelLedgerConfig = {
      enabled,
      mode,
      ...(mode === "when_posted" && stateField.trim() ? { stateField: stateField.trim() } : {}),
      postedStates: postedStates.length > 0 ? postedStates : ["posted"],
      ...(dateField.trim() ? { dateField: dateField.trim() } : {}),
      negateFields,
      ...(lineO2mField.trim() ? { lineO2mField: lineO2mField.trim() } : {}),
      lineNegateFields: existing?.lineNegateFields ?? [],
      lineSwapPairs: cleanedSwapPairs,
      ...(balanceCheckEnabled &&
      balanceO2mField.trim() &&
      balanceDebitField.trim() &&
      balanceCreditField.trim()
        ? {
            balanceCheck: {
              o2mField: balanceO2mField.trim(),
              debitField: balanceDebitField.trim(),
              creditField: balanceCreditField.trim(),
            },
          }
        : {}),
    };

    saveMutation.mutate(ledgerConfig);
  }

  const isDisabled = disabled || saveMutation.isPending;

  return (
    <Card data-testid="model-ledger-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Lock className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <span>{t("builder.ledger.title")}</span>
        </CardTitle>
        <CardDescription>{t("builder.ledger.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          {formError && (
            <div
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {formError}
            </div>
          )}

          <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={enabled}
              disabled={isDisabled}
              data-testid="ledger-enabled-checkbox"
              onChange={(e) => setEnabled(e.target.checked)}
              className="h-4 w-4 rounded border-input"
            />
            <span>{t("builder.ledger.enabledLabel")}</span>
          </label>

          {enabled && (
            <div className="space-y-4 rounded-md border border-border bg-muted/20 p-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="ledger-mode">{t("builder.ledger.modeLabel")}</Label>
                  <select
                    id="ledger-mode"
                    value={mode}
                    disabled={isDisabled}
                    data-testid="ledger-mode-select"
                    onChange={(e) => setMode(e.target.value as LedgerMode)}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    <option value="when_posted">{t("builder.ledger.modeWhenPosted")}</option>
                    <option value="always">{t("builder.ledger.modeAlways")}</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="ledger-date-field">{t("builder.ledger.dateFieldLabel")}</Label>
                  <select
                    id="ledger-date-field"
                    value={dateField}
                    disabled={isDisabled}
                    data-testid="ledger-date-field-select"
                    onChange={(e) => setDateField(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    <option value="">{t("builder.ledger.noneOption")}</option>
                    {dateCandidateFields.map((field) => (
                      <option key={field.id} value={field.apiName}>
                        {formatFieldOption(field)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {mode === "when_posted" && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="ledger-state-field">
                      {t("builder.ledger.stateFieldLabel")}
                    </Label>
                    <select
                      id="ledger-state-field"
                      value={stateField}
                      disabled={isDisabled}
                      data-testid="ledger-state-field-select"
                      onChange={(e) => setStateField(e.target.value)}
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    >
                      <option value="">{t("builder.ledger.selectFieldOption")}</option>
                      {stateCandidateFields.map((field) => (
                        <option key={field.id} value={field.apiName}>
                          {formatFieldOption(field)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="ledger-posted-states">
                      {t("builder.ledger.postedStatesLabel")}
                    </Label>
                    <Input
                      id="ledger-posted-states"
                      type="text"
                      value={postedStatesText}
                      disabled={isDisabled}
                      data-testid="ledger-posted-states-input"
                      placeholder={t("builder.ledger.postedStatesPlaceholder")}
                      onChange={(e) => setPostedStatesText(e.target.value)}
                    />
                  </div>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="ledger-negate-fields">
                    {t("builder.ledger.negateFieldsLabel")}
                  </Label>
                  <Input
                    id="ledger-negate-fields"
                    type="text"
                    value={negateFieldsText}
                    disabled={isDisabled}
                    data-testid="ledger-negate-fields-input"
                    placeholder={t("builder.ledger.negateFieldsPlaceholder")}
                    onChange={(e) => setNegateFieldsText(e.target.value)}
                  />
                  {numericFields.length > 0 && (
                    <p className="text-xs text-muted-foreground">
                      {t("builder.ledger.numericFieldsHint", {
                        fields: numericFields.map((f) => f.apiName).join(", "),
                      })}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="ledger-line-o2m">{t("builder.ledger.lineO2mFieldLabel")}</Label>
                  <select
                    id="ledger-line-o2m"
                    value={lineO2mField}
                    disabled={isDisabled}
                    data-testid="ledger-line-o2m-select"
                    onChange={(e) => setLineO2mField(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    <option value="">{t("builder.ledger.noneOption")}</option>
                    {o2mFields.map((field) => (
                      <option key={field.id} value={field.apiName}>
                        {formatFieldOption(field)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Label>{t("builder.ledger.lineSwapPairsLabel")}</Label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isDisabled}
                    data-testid="ledger-add-swap-pair-btn"
                    onClick={handleAddSwapPair}
                  >
                    <Plus className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("builder.ledger.addSwapPair")}</span>
                  </Button>
                </div>
                {lineSwapPairs.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {t("builder.ledger.noSwapPairsHint")}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {lineSwapPairs.map((pair, index) => (
                      <div key={index} className="flex flex-wrap items-center gap-2">
                        <Input
                          type="text"
                          value={pair.fieldA}
                          disabled={isDisabled}
                          data-testid={`ledger-swap-a-${index}`}
                          aria-label={t("builder.ledger.swapFieldALabel")}
                          placeholder={t("builder.ledger.swapFieldAPlaceholder")}
                          onChange={(e) => handleUpdateSwapPair(index, "fieldA", e.target.value)}
                          className="w-40"
                        />
                        <span className="text-xs text-muted-foreground" aria-hidden="true">
                          {t("builder.ledger.swapArrow")}
                        </span>
                        <Input
                          type="text"
                          value={pair.fieldB}
                          disabled={isDisabled}
                          data-testid={`ledger-swap-b-${index}`}
                          aria-label={t("builder.ledger.swapFieldBLabel")}
                          placeholder={t("builder.ledger.swapFieldBPlaceholder")}
                          onChange={(e) => handleUpdateSwapPair(index, "fieldB", e.target.value)}
                          className="w-40"
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          disabled={isDisabled}
                          data-testid={`ledger-remove-swap-${index}`}
                          aria-label={t("builder.ledger.removeSwapPair")}
                          onClick={() => handleRemoveSwapPair(index)}
                        >
                          <Trash2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-3 border-t border-border pt-3">
                <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                  <input
                    type="checkbox"
                    checked={balanceCheckEnabled}
                    disabled={isDisabled}
                    data-testid="ledger-balance-check-enabled"
                    onChange={(e) => setBalanceCheckEnabled(e.target.checked)}
                    className="h-4 w-4 rounded border-input"
                  />
                  <span>{t("builder.ledger.balanceCheckLabel")}</span>
                </label>

                {balanceCheckEnabled && (
                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="ledger-balance-o2m">
                        {t("builder.ledger.balanceO2mLabel")}
                      </Label>
                      <select
                        id="ledger-balance-o2m"
                        value={balanceO2mField}
                        disabled={isDisabled}
                        data-testid="ledger-balance-o2m-select"
                        onChange={(e) => setBalanceO2mField(e.target.value)}
                        className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      >
                        <option value="">{t("builder.ledger.selectFieldOption")}</option>
                        {o2mFields.map((field) => (
                          <option key={field.id} value={field.apiName}>
                            {formatFieldOption(field)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="ledger-balance-debit">
                        {t("builder.ledger.balanceDebitLabel")}
                      </Label>
                      <Input
                        id="ledger-balance-debit"
                        type="text"
                        value={balanceDebitField}
                        disabled={isDisabled}
                        data-testid="ledger-balance-debit-input"
                        onChange={(e) => setBalanceDebitField(e.target.value)}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="ledger-balance-credit">
                        {t("builder.ledger.balanceCreditLabel")}
                      </Label>
                      <Input
                        id="ledger-balance-credit"
                        type="text"
                        value={balanceCreditField}
                        disabled={isDisabled}
                        data-testid="ledger-balance-credit-input"
                        onChange={(e) => setBalanceCreditField(e.target.value)}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <Button type="submit" disabled={isDisabled} data-testid="ledger-save-btn">
              {saveMutation.isPending ? t("builder.ledger.saving") : t("builder.ledger.save")}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
