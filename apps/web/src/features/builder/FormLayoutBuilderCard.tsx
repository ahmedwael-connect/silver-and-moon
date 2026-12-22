import {
  type FormLayout,
  type FormLayoutSection,
  type FormLayoutTab,
  type ModelWithFieldsDto,
} from "@erp/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Plus, Trash2, X } from "lucide-react";
import { type ReactElement, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { clearCatalogEtagCache } from "@/lib/api/catalog";
import { updateModelSettings } from "@/lib/api/meta";
import { queryKeys } from "@/lib/query-keys";

export interface FormLayoutBuilderCardProps {
  model: ModelWithFieldsDto;
  disabled: boolean;
  onReloadModel: () => Promise<void>;
}

function moveItem<T>(items: readonly T[], index: number, delta: -1 | 1): T[] {
  const target = index + delta;
  if (target < 0 || target >= items.length) return [...items];
  const copy = [...items];
  const a = copy[index];
  const b = copy[target];
  if (a === undefined || b === undefined) return [...items];
  copy[index] = b;
  copy[target] = a;
  return copy;
}

export function FormLayoutBuilderCard({
  model,
  disabled,
  onReloadModel,
}: FormLayoutBuilderCardProps): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const activeFields = useMemo(
    () =>
      [...model.fields]
        .filter((f) => f.status === "active")
        .sort((a, b) => a.position - b.position),
    [model.fields],
  );
  const fieldsById = useMemo(() => new Map(activeFields.map((f) => [f.id, f])), [activeFields]);

  const [headerFieldIds, setHeaderFieldIds] = useState<string[]>(
    () => model.settings?.formLayout?.headerFieldIds ?? [],
  );
  const [sections, setSections] = useState<FormLayoutSection[]>(
    () => model.settings?.formLayout?.sections ?? [],
  );
  const [tabs, setTabs] = useState<FormLayoutTab[]>(() => model.settings?.formLayout?.tabs ?? []);

  const [headerPickId, setHeaderPickId] = useState("");
  const [newSectionTitle, setNewSectionTitle] = useState("");
  const [sectionPickIds, setSectionPickIds] = useState<Record<string, string>>({});
  const [newTabTitle, setNewTabTitle] = useState("");
  const [tabPickIds, setTabPickIds] = useState<Record<string, string>>({});

  useEffect(() => {
    const layout = model.settings?.formLayout;
    setHeaderFieldIds(layout?.headerFieldIds ?? []);
    setSections(layout?.sections ?? []);
    setTabs(layout?.tabs ?? []);
  }, [model.id, model.revision, model.settings?.formLayout]);

  const placedIds = useMemo(() => {
    const set = new Set<string>(headerFieldIds);
    for (const sec of sections) {
      for (const fid of sec.fieldIds) set.add(fid);
    }
    for (const tab of tabs) {
      for (const fid of tab.fieldIds) set.add(fid);
    }
    return set;
  }, [headerFieldIds, sections, tabs]);

  const unplacedFields = useMemo(
    () => activeFields.filter((f) => !placedIds.has(f.id)),
    [activeFields, placedIds],
  );

  const saveMutation = useMutation({
    mutationFn: (nextLayout: FormLayout | null) =>
      updateModelSettings(model.id, {
        baseRevision: model.revision,
        displayFieldId: model.settings?.displayFieldId ?? null,
        displayTemplate: model.settings?.displayTemplate ?? null,
        defaultColumnIds: model.settings?.defaultColumnIds ?? null,
        ...(model.settings?.softDelete !== undefined
          ? { softDelete: model.settings.softDelete }
          : {}),
        formLayout: nextLayout,
      }),
    onSuccess: async () => {
      clearCatalogEtagCache();
      await queryClient.invalidateQueries({ queryKey: queryKeys.meta.model(model.id) });
      await onReloadModel();
      toast.success(t("builder.formLayout.savedToast"));
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : t("form.errors.generic"));
    },
  });

  function handleSave(): void {
    const hasAny = headerFieldIds.length > 0 || sections.length > 0 || tabs.length > 0;
    const payload: FormLayout | null = hasAny
      ? {
          ...(headerFieldIds.length > 0 ? { headerFieldIds } : {}),
          ...(sections.length > 0 ? { sections } : {}),
          ...(tabs.length > 0 ? { tabs } : {}),
        }
      : null;
    saveMutation.mutate(payload);
  }

  function handleAddSection(): void {
    const title = newSectionTitle.trim();
    if (!title) return;
    const id = `sec_${Date.now()}_${sections.length + 1}`;
    setSections((prev) => [...prev, { id, title, collapsed: false, fieldIds: [] }]);
    setNewSectionTitle("");
  }

  function handleAddTab(): void {
    const title = newTabTitle.trim();
    if (!title) return;
    const id = `tab_${Date.now()}_${tabs.length + 1}`;
    setTabs((prev) => [...prev, { id, title, fieldIds: [] }]);
    setNewTabTitle("");
  }

  return (
    <Card data-testid="form-layout-builder-card">
      <CardHeader>
        <CardTitle>{t("builder.formLayout.heading")}</CardTitle>
        <CardDescription>{t("builder.formLayout.description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Header Band */}
        <div className="space-y-3 rounded-md border border-border p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">{t("builder.formLayout.headerHeading")}</h3>
            <span className="text-xs text-muted-foreground">
              {t("builder.formLayout.fieldCount", { count: headerFieldIds.length })}
            </span>
          </div>

          {headerFieldIds.length > 0 && (
            <ul className="space-y-1.5">
              {headerFieldIds.map((fid, idx) => {
                const field = fieldsById.get(fid);
                return (
                  <li
                    key={fid}
                    className="flex items-center justify-between gap-2 rounded border border-border bg-muted/20 px-3 py-1.5 text-sm"
                  >
                    <span>{field?.label ?? fid}</span>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={disabled || idx === 0}
                        aria-label={t("builder.formLayout.moveUp")}
                        onClick={() => setHeaderFieldIds((prev) => moveItem(prev, idx, -1))}
                      >
                        <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={disabled || idx === headerFieldIds.length - 1}
                        aria-label={t("builder.formLayout.moveDown")}
                        onClick={() => setHeaderFieldIds((prev) => moveItem(prev, idx, 1))}
                      >
                        <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={disabled}
                        aria-label={t("builder.formLayout.removeField")}
                        onClick={() => setHeaderFieldIds((prev) => prev.filter((id) => id !== fid))}
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={t("builder.formLayout.selectField")}
              data-testid="layout-header-field-select"
              value={headerPickId}
              disabled={disabled || unplacedFields.length === 0}
              onChange={(e) => setHeaderPickId(e.target.value)}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="">{t("builder.formLayout.selectField")}</option>
              {unplacedFields.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled || !headerPickId}
              data-testid="layout-header-add-btn"
              onClick={() => {
                if (!headerPickId) return;
                setHeaderFieldIds((prev) => [...prev, headerPickId]);
                setHeaderPickId("");
              }}
            >
              <Plus className="me-1 h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("builder.formLayout.addField")}</span>
            </Button>
          </div>
        </div>

        {/* Sections */}
        <div className="space-y-3 rounded-md border border-border p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">{t("builder.formLayout.sectionsHeading")}</h3>
            <div className="flex items-center gap-2">
              <Input
                value={newSectionTitle}
                onChange={(e) => setNewSectionTitle(e.target.value)}
                placeholder={t("builder.formLayout.sectionTitlePlaceholder")}
                data-testid="new-section-title-input"
                className="h-8 w-48"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={disabled || newSectionTitle.trim().length === 0}
                data-testid="add-layout-section-btn"
                onClick={handleAddSection}
              >
                <Plus className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("builder.formLayout.addSection")}</span>
              </Button>
            </div>
          </div>

          {sections.map((sec, sIdx) => {
            const pickId = sectionPickIds[sec.id] ?? "";
            return (
              <div
                key={sec.id}
                data-testid={`layout-section-editor-${sIdx}`}
                className="space-y-3 rounded-md border border-border bg-muted/10 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-3">
                    <Input
                      value={sec.title}
                      onChange={(e) =>
                        setSections((prev) =>
                          prev.map((item, idx) =>
                            idx === sIdx ? { ...item, title: e.target.value } : item,
                          ),
                        )
                      }
                      aria-label={t("builder.formLayout.sectionTitlePlaceholder")}
                      className="h-8 w-48"
                    />
                    <Label className="flex items-center gap-1.5 text-xs">
                      <input
                        type="checkbox"
                        checked={Boolean(sec.collapsed)}
                        onChange={(e) =>
                          setSections((prev) =>
                            prev.map((item, idx) =>
                              idx === sIdx ? { ...item, collapsed: e.target.checked } : item,
                            ),
                          )
                        }
                        className="h-4 w-4 rounded border-input"
                      />
                      <span>{t("builder.formLayout.collapsedByDefault")}</span>
                    </Label>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={disabled || sIdx === 0}
                      aria-label={t("builder.formLayout.moveUp")}
                      onClick={() => setSections((prev) => moveItem(prev, sIdx, -1))}
                    >
                      <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={disabled || sIdx === sections.length - 1}
                      aria-label={t("builder.formLayout.moveDown")}
                      onClick={() => setSections((prev) => moveItem(prev, sIdx, 1))}
                    >
                      <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={disabled}
                      aria-label={t("builder.formLayout.deleteSection")}
                      onClick={() => setSections((prev) => prev.filter((_, idx) => idx !== sIdx))}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                    </Button>
                  </div>
                </div>

                {sec.fieldIds.length > 0 && (
                  <ul className="space-y-1">
                    {sec.fieldIds.map((fid, fIdx) => (
                      <li
                        key={fid}
                        className="flex items-center justify-between gap-2 rounded border border-border bg-background px-2.5 py-1 text-sm"
                      >
                        <span>{fieldsById.get(fid)?.label ?? fid}</span>
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={disabled || fIdx === 0}
                            aria-label={t("builder.formLayout.moveUp")}
                            onClick={() =>
                              setSections((prev) =>
                                prev.map((item, idx) =>
                                  idx === sIdx
                                    ? { ...item, fieldIds: moveItem(item.fieldIds, fIdx, -1) }
                                    : item,
                                ),
                              )
                            }
                          >
                            <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={disabled || fIdx === sec.fieldIds.length - 1}
                            aria-label={t("builder.formLayout.moveDown")}
                            onClick={() =>
                              setSections((prev) =>
                                prev.map((item, idx) =>
                                  idx === sIdx
                                    ? { ...item, fieldIds: moveItem(item.fieldIds, fIdx, 1) }
                                    : item,
                                ),
                              )
                            }
                          >
                            <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={disabled}
                            aria-label={t("builder.formLayout.removeField")}
                            onClick={() =>
                              setSections((prev) =>
                                prev.map((item, idx) =>
                                  idx === sIdx
                                    ? {
                                        ...item,
                                        fieldIds: item.fieldIds.filter((id) => id !== fid),
                                      }
                                    : item,
                                ),
                              )
                            }
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label={t("builder.formLayout.selectField")}
                    data-testid={`layout-section-field-select-${sIdx}`}
                    value={pickId}
                    disabled={disabled || unplacedFields.length === 0}
                    onChange={(e) =>
                      setSectionPickIds((prev) => ({ ...prev, [sec.id]: e.target.value }))
                    }
                    className="h-8 rounded-md border border-input bg-background px-2.5 text-sm"
                  >
                    <option value="">{t("builder.formLayout.selectField")}</option>
                    {unplacedFields.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={disabled || !pickId}
                    data-testid={`layout-section-add-btn-${sIdx}`}
                    onClick={() => {
                      if (!pickId) return;
                      setSections((prev) =>
                        prev.map((item, idx) =>
                          idx === sIdx ? { ...item, fieldIds: [...item.fieldIds, pickId] } : item,
                        ),
                      );
                      setSectionPickIds((prev) => ({ ...prev, [sec.id]: "" }));
                    }}
                  >
                    <Plus className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("builder.formLayout.addField")}</span>
                  </Button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Tabs */}
        <div className="space-y-3 rounded-md border border-border p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">{t("builder.formLayout.tabsHeading")}</h3>
            <div className="flex items-center gap-2">
              <Input
                value={newTabTitle}
                onChange={(e) => setNewTabTitle(e.target.value)}
                placeholder={t("builder.formLayout.tabTitlePlaceholder")}
                data-testid="new-tab-title-input"
                className="h-8 w-48"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={disabled || newTabTitle.trim().length === 0}
                data-testid="add-layout-tab-btn"
                onClick={handleAddTab}
              >
                <Plus className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("builder.formLayout.addTab")}</span>
              </Button>
            </div>
          </div>

          {tabs.map((tab, tIdx) => {
            const pickId = tabPickIds[tab.id] ?? "";
            return (
              <div
                key={tab.id}
                data-testid={`layout-tab-editor-${tIdx}`}
                className="space-y-3 rounded-md border border-border bg-muted/10 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Input
                    value={tab.title}
                    onChange={(e) =>
                      setTabs((prev) =>
                        prev.map((item, idx) =>
                          idx === tIdx ? { ...item, title: e.target.value } : item,
                        ),
                      )
                    }
                    aria-label={t("builder.formLayout.tabTitlePlaceholder")}
                    className="h-8 w-48"
                  />
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={disabled || tIdx === 0}
                      aria-label={t("builder.formLayout.moveUp")}
                      onClick={() => setTabs((prev) => moveItem(prev, tIdx, -1))}
                    >
                      <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={disabled || tIdx === tabs.length - 1}
                      aria-label={t("builder.formLayout.moveDown")}
                      onClick={() => setTabs((prev) => moveItem(prev, tIdx, 1))}
                    >
                      <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={disabled}
                      aria-label={t("builder.formLayout.deleteTab")}
                      onClick={() => setTabs((prev) => prev.filter((_, idx) => idx !== tIdx))}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                    </Button>
                  </div>
                </div>

                {tab.fieldIds.length > 0 && (
                  <ul className="space-y-1">
                    {tab.fieldIds.map((fid, fIdx) => (
                      <li
                        key={fid}
                        className="flex items-center justify-between gap-2 rounded border border-border bg-background px-2.5 py-1 text-sm"
                      >
                        <span>{fieldsById.get(fid)?.label ?? fid}</span>
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={disabled || fIdx === 0}
                            aria-label={t("builder.formLayout.moveUp")}
                            onClick={() =>
                              setTabs((prev) =>
                                prev.map((item, idx) =>
                                  idx === tIdx
                                    ? { ...item, fieldIds: moveItem(item.fieldIds, fIdx, -1) }
                                    : item,
                                ),
                              )
                            }
                          >
                            <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={disabled || fIdx === tab.fieldIds.length - 1}
                            aria-label={t("builder.formLayout.moveDown")}
                            onClick={() =>
                              setTabs((prev) =>
                                prev.map((item, idx) =>
                                  idx === tIdx
                                    ? { ...item, fieldIds: moveItem(item.fieldIds, fIdx, 1) }
                                    : item,
                                ),
                              )
                            }
                          >
                            <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={disabled}
                            aria-label={t("builder.formLayout.removeField")}
                            onClick={() =>
                              setTabs((prev) =>
                                prev.map((item, idx) =>
                                  idx === tIdx
                                    ? {
                                        ...item,
                                        fieldIds: item.fieldIds.filter((id) => id !== fid),
                                      }
                                    : item,
                                ),
                              )
                            }
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label={t("builder.formLayout.selectField")}
                    data-testid={`layout-tab-field-select-${tIdx}`}
                    value={pickId}
                    disabled={disabled || unplacedFields.length === 0}
                    onChange={(e) =>
                      setTabPickIds((prev) => ({ ...prev, [tab.id]: e.target.value }))
                    }
                    className="h-8 rounded-md border border-input bg-background px-2.5 text-sm"
                  >
                    <option value="">{t("builder.formLayout.selectField")}</option>
                    {unplacedFields.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={disabled || !pickId}
                    data-testid={`layout-tab-add-btn-${tIdx}`}
                    onClick={() => {
                      if (!pickId) return;
                      setTabs((prev) =>
                        prev.map((item, idx) =>
                          idx === tIdx ? { ...item, fieldIds: [...item.fieldIds, pickId] } : item,
                        ),
                      );
                      setTabPickIds((prev) => ({ ...prev, [tab.id]: "" }));
                    }}
                  >
                    <Plus className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("builder.formLayout.addField")}</span>
                  </Button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Live Preview Summary */}
        <div
          data-testid="form-layout-preview"
          className="rounded-md border border-dashed border-border bg-muted/20 p-3 text-xs text-muted-foreground"
        >
          {t("builder.formLayout.previewSummary", {
            header: headerFieldIds.length,
            sections: sections.length,
            tabs: tabs.length,
            unplaced: unplacedFields.length,
          })}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled || saveMutation.isPending}
            data-testid="reset-form-layout-btn"
            onClick={() => saveMutation.mutate(null)}
          >
            {t("builder.formLayout.resetLayout")}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={disabled || saveMutation.isPending}
            data-testid="save-form-layout-btn"
            onClick={handleSave}
          >
            {saveMutation.isPending ? t("form.saving") : t("builder.formLayout.saveLayout")}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
