import {
  buildPrintDesignPreset,
  compilePrintDesignToHtmlCss,
  type FieldDto,
  PRINT_DESIGN_ALIGNS,
  PRINT_DESIGN_BLOCK_TYPES,
  PRINT_DESIGN_CODE_KINDS,
  PRINT_DESIGN_DIVIDER_STYLES,
  PRINT_DESIGN_FIELD_FORMATS,
  PRINT_DESIGN_FONT_SCALES,
  PRINT_DESIGN_PRESETS,
  PRINT_DESIGN_TABLE_HEADER_STYLES,
  PRINT_DESIGN_TEXT_TONES,
  PRINT_DESIGN_TOTAL_FORMATS,
  type PrintDesignAlign,
  type PrintDesignBlock,
  type PrintDesignBlockType,
  type PrintDesignCodeKind,
  type PrintDesignDividerStyle,
  type PrintDesignDocument,
  type PrintDesignFieldFormat,
  type PrintDesignFontScale,
  type PrintDesignPresetField,
  type PrintDesignPresetId,
  type PrintDesignTableHeaderStyle,
  type PrintDesignTextTone,
  type PrintDesignTotalFormat,
  type PrintDirection,
  type PrintOrientation,
  type PrintPaperSize,
} from "@erp/shared";
import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from "lucide-react";
import { type ReactElement, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fetchRecordList } from "@/lib/api/data";
import { previewPrintTemplate } from "@/lib/api/print-templates";
import { buildLivePreviewHtml } from "./print-helpers.js";

export interface VisualPrintDesignerProps {
  design: PrintDesignDocument;
  onChange: (next: PrintDesignDocument) => void;
  modelId?: string;
  modelLabel: string;
  fields: readonly FieldDto[];
  appApiName?: string;
  modelApiName?: string;
  companyId?: string | null;
  childFieldsByRelation?: Record<string, readonly PrintDesignPresetField[]>;
  paperSize: PrintPaperSize;
  orientation: PrintOrientation;
  direction: PrintDirection;
  title: string;
  headerHtml?: string;
  footerHtml?: string;
  showPageNumbers?: boolean;
  previewLang: "en" | "ar";
  onPreviewLangChange: (lang: "en" | "ar") => void;
}

interface RealRecordOption {
  id: string;
  label: string;
}

function makeBlockId(type: PrintDesignBlockType): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `blk_${type.slice(0, 6)}_${rand}`;
}

function createDefaultBlock(
  type: PrintDesignBlockType,
  fields: readonly FieldDto[],
  modelLabel: string,
): PrintDesignBlock {
  const id = makeBlockId(type);
  const firstScalar = fields.find(
    (f) => f.type !== "one_to_many" && f.type !== "many_to_many" && f.type !== "file",
  );
  const firstO2m = fields.find((f) => f.type === "one_to_many");
  const firstMoney = fields.find((f) => f.type === "decimal" || f.type === "number");

  switch (type) {
    case "company_header":
      return {
        id,
        type,
        showCompanyName: true,
        showCompanyCode: true,
        subtitle: "",
        align: "start",
      };
    case "document_title":
      return {
        id,
        type,
        title: modelLabel || "Document",
        badgeField: "",
        metaFields: firstScalar
          ? [{ label: firstScalar.label, fieldApiName: firstScalar.apiName, format: "plain" }]
          : [],
      };
    case "field_grid":
      return {
        id,
        type,
        title: "",
        columns: 2,
        items: firstScalar
          ? [{ label: firstScalar.label, fieldApiName: firstScalar.apiName, format: "plain" }]
          : [],
      };
    case "line_items_table":
      return {
        id,
        type,
        title: firstO2m?.label ?? "",
        relationField: firstO2m?.apiName ?? "lines",
        showRowIndex: true,
        columns: [
          { label: "Description", fieldApiName: "description", align: "start", format: "plain" },
          { label: "Qty", fieldApiName: "qty", align: "end", format: "number" },
          {
            label: "Subtotal",
            fieldApiName: "subtotal",
            align: "end",
            format: "money",
            currency: "SAR",
          },
        ],
      };
    case "totals_box":
      return {
        id,
        type,
        rows: [
          {
            label: firstMoney?.label ?? "Total",
            fieldApiName: firstMoney?.apiName ?? "total",
            format: "money",
            currency: "SAR",
            highlight: true,
          },
        ],
      };
    case "code_block":
      return {
        id,
        type,
        kind: "qr",
        label: "QR",
        valueField: firstScalar?.apiName ?? "id",
        align: "start",
      };
    case "text_block":
      return {
        id,
        type,
        title: "",
        body: "",
        tone: "plain",
      };
    case "signature_row":
      return {
        id,
        type,
        labels: ["Prepared By", "Authorized Signature"],
      };
    case "divider":
      return {
        id,
        type,
        style: "solid",
      };
    case "spacer":
      return {
        id,
        type,
        heightPx: 16,
      };
  }
}

function summarizeRecordOption(rec: Record<string, unknown>, fields: readonly FieldDto[]): string {
  const id = typeof rec["id"] === "string" ? rec["id"] : "";
  const candidateKeys = [
    "name",
    "number",
    "invoice_number",
    "order_number",
    "reference",
    "ref",
    "code",
    "title",
  ];
  for (const key of candidateKeys) {
    const val = rec[key];
    if (typeof val === "string" && val.trim().length > 0) {
      return `${val.trim()} (${id.slice(0, 8)})`;
    }
  }
  const firstTextField = fields.find((f) => f.type === "text");
  if (firstTextField) {
    const val = rec[firstTextField.apiName];
    if (typeof val === "string" && val.trim().length > 0) {
      return `${val.trim()} (${id.slice(0, 8)})`;
    }
  }
  return id.slice(0, 12) || "Record";
}

export function VisualPrintDesigner({
  design,
  onChange,
  modelId,
  modelLabel,
  fields,
  appApiName,
  modelApiName,
  companyId = null,
  childFieldsByRelation,
  paperSize,
  orientation,
  direction,
  title,
  headerHtml,
  footerHtml,
  showPageNumbers,
  previewLang,
  onPreviewLangChange,
}: VisualPrintDesignerProps): ReactElement {
  const { t } = useTranslation();
  const [selectedIndex, setSelectedIndex] = useState<number>(design.blocks.length > 0 ? 0 : -1);
  const [previewSource, setPreviewSource] = useState<"sample" | string>("sample");
  const [recordOptions, setRecordOptions] = useState<RealRecordOption[]>([]);
  const [recordLoadError, setRecordLoadError] = useState(false);
  const [realPreviewHtml, setRealPreviewHtml] = useState<string | null>(null);
  const [realPreviewLoading, setRealPreviewLoading] = useState(false);
  const [realPreviewFallback, setRealPreviewFallback] = useState(false);

  const canUseRealRecords = Boolean(modelId && appApiName && modelApiName);

  const presetFields = useMemo<PrintDesignPresetField[]>(
    () => fields.map((f) => ({ apiName: f.apiName, label: f.label, type: f.type })),
    [fields],
  );
  const scalarFields = useMemo(
    () => fields.filter((f) => f.type !== "one_to_many" && f.type !== "many_to_many"),
    [fields],
  );
  const o2mFields = useMemo(() => fields.filter((f) => f.type === "one_to_many"), [fields]);

  const compiled = useMemo(() => {
    try {
      return compilePrintDesignToHtmlCss(design);
    } catch {
      return { htmlBody: "", css: "" };
    }
  }, [design]);

  const samplePreviewHtml = useMemo(
    () =>
      buildLivePreviewHtml({
        title: title || modelLabel,
        htmlBody: compiled.htmlBody,
        css: compiled.css,
        ...(headerHtml !== undefined ? { headerHtml } : {}),
        ...(footerHtml !== undefined ? { footerHtml } : {}),
        ...(showPageNumbers !== undefined ? { showPageNumbers } : {}),
        paperSize,
        orientation,
        direction,
        lang: previewLang,
        fields,
      }),
    [
      title,
      modelLabel,
      compiled.htmlBody,
      compiled.css,
      headerHtml,
      footerHtml,
      showPageNumbers,
      paperSize,
      orientation,
      direction,
      previewLang,
      fields,
    ],
  );

  useEffect(() => {
    if (!canUseRealRecords || !appApiName || !modelApiName) {
      setRecordOptions([]);
      return;
    }
    const controller = new AbortController();
    setRecordLoadError(false);
    fetchRecordList(
      {
        companyId,
        app: appApiName,
        model: modelApiName,
        limit: 20,
        offset: 0,
        withTotal: false,
      },
      controller.signal,
    )
      .then((res) => {
        const opts: RealRecordOption[] = [];
        for (const row of res.data) {
          const rec = row as Record<string, unknown>;
          const id = typeof rec["id"] === "string" ? rec["id"] : "";
          if (!id) continue;
          opts.push({ id, label: summarizeRecordOption(rec, fields) });
        }
        setRecordOptions(opts);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setRecordOptions([]);
          setRecordLoadError(true);
        }
      });
    return () => controller.abort();
  }, [canUseRealRecords, companyId, appApiName, modelApiName, fields]);

  useEffect(() => {
    if (previewSource === "sample" || !modelId || !compiled.htmlBody) {
      setRealPreviewHtml(null);
      setRealPreviewFallback(false);
      setRealPreviewLoading(false);
      return;
    }
    const controller = new AbortController();
    setRealPreviewLoading(true);
    setRealPreviewFallback(false);
    previewPrintTemplate(
      {
        modelId,
        recordId: previewSource,
        htmlBody: compiled.htmlBody,
        css: compiled.css,
        ...(headerHtml !== undefined ? { headerHtml } : {}),
        ...(footerHtml !== undefined ? { footerHtml } : {}),
        ...(showPageNumbers !== undefined ? { showPageNumbers } : {}),
        paperSize,
        orientation,
        direction,
        lang: previewLang,
      },
      companyId,
      controller.signal,
    )
      .then((res) => {
        if (!controller.signal.aborted) {
          setRealPreviewHtml(res.html);
          setRealPreviewLoading(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setRealPreviewHtml(null);
          setRealPreviewFallback(true);
          setRealPreviewLoading(false);
        }
      });
    return () => controller.abort();
  }, [
    previewSource,
    modelId,
    compiled.htmlBody,
    compiled.css,
    headerHtml,
    footerHtml,
    showPageNumbers,
    paperSize,
    orientation,
    direction,
    previewLang,
    companyId,
  ]);

  const effectiveSelectedIndex =
    selectedIndex >= 0 && selectedIndex < design.blocks.length
      ? selectedIndex
      : design.blocks.length > 0
        ? 0
        : -1;
  const selectedBlock = effectiveSelectedIndex >= 0 ? design.blocks[effectiveSelectedIndex] : null;

  const updateTheme = (patch: Partial<PrintDesignDocument["theme"]>): void => {
    onChange({ ...design, theme: { ...design.theme, ...patch } });
  };

  const applyPreset = (presetId: PrintDesignPresetId): void => {
    const next = buildPrintDesignPreset(presetId, modelLabel, presetFields);
    onChange(next);
    setSelectedIndex(next.blocks.length > 0 ? 0 : -1);
  };

  const addBlock = (type: PrintDesignBlockType): void => {
    const created = createDefaultBlock(type, fields, modelLabel);
    const nextBlocks = [...design.blocks, created];
    onChange({ ...design, blocks: nextBlocks });
    setSelectedIndex(nextBlocks.length - 1);
  };

  const updateBlockAt = (idx: number, nextBlock: PrintDesignBlock): void => {
    const nextBlocks = design.blocks.map((b, i) => (i === idx ? nextBlock : b));
    onChange({ ...design, blocks: nextBlocks });
  };

  const moveBlock = (idx: number, delta: -1 | 1): void => {
    const target = idx + delta;
    if (target < 0 || target >= design.blocks.length) return;
    const nextBlocks = [...design.blocks];
    const [item] = nextBlocks.splice(idx, 1);
    if (!item) return;
    nextBlocks.splice(target, 0, item);
    onChange({ ...design, blocks: nextBlocks });
    setSelectedIndex(target);
  };

  const duplicateBlock = (idx: number): void => {
    const source = design.blocks[idx];
    if (!source) return;
    const copy = structuredClone(source);
    copy.id = makeBlockId(source.type);
    const nextBlocks = [...design.blocks];
    nextBlocks.splice(idx + 1, 0, copy);
    onChange({ ...design, blocks: nextBlocks });
    setSelectedIndex(idx + 1);
  };

  const removeBlock = (idx: number): void => {
    const nextBlocks = design.blocks.filter((_, i) => i !== idx);
    onChange({ ...design, blocks: nextBlocks });
    if (nextBlocks.length === 0) {
      setSelectedIndex(-1);
    } else if (effectiveSelectedIndex >= nextBlocks.length) {
      setSelectedIndex(nextBlocks.length - 1);
    }
  };

  const formatFieldOption = (f: { apiName: string; label: string }): string =>
    `${f.label} (${f.apiName})`;

  const renderFieldSelect = (
    value: string,
    onSelect: (val: string) => void,
    testId?: string,
    options?: readonly { apiName: string; label: string }[],
  ): ReactElement => {
    const list = options ?? scalarFields;
    return (
      <select
        value={value}
        data-testid={testId}
        onChange={(e) => onSelect(e.target.value)}
        className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs shadow-xs"
      >
        <option value="">{t("builder.printDesigner.noneOption")}</option>
        {list.map((f) => (
          <option key={f.apiName} value={f.apiName}>
            {formatFieldOption(f)}
          </option>
        ))}
        {value && !list.some((f) => f.apiName === value) && <option value={value}>{value}</option>}
      </select>
    );
  };

  const renderInspector = (block: PrintDesignBlock, idx: number): ReactElement => {
    switch (block.type) {
      case "company_header":
        return (
          <div className="space-y-2.5">
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={block.showCompanyName}
                onChange={(e) =>
                  updateBlockAt(idx, { ...block, showCompanyName: e.target.checked })
                }
              />
              <span>{t("builder.printDesigner.inspector.showCompanyName")}</span>
            </label>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={block.showCompanyCode}
                onChange={(e) =>
                  updateBlockAt(idx, { ...block, showCompanyCode: e.target.checked })
                }
              />
              <span>{t("builder.printDesigner.inspector.showCompanyCode")}</span>
            </label>
            <div className="space-y-1">
              <Label className="text-xs">{t("builder.printDesigner.inspector.subtitle")}</Label>
              <Input
                value={block.subtitle ?? ""}
                className="h-8 text-xs"
                onChange={(e) => updateBlockAt(idx, { ...block, subtitle: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("builder.printDesigner.inspector.align")}</Label>
              <select
                value={block.align}
                onChange={(e) =>
                  updateBlockAt(idx, { ...block, align: e.target.value as PrintDesignAlign })
                }
                className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
              >
                {PRINT_DESIGN_ALIGNS.map((a) => (
                  <option key={a} value={a}>
                    {t(`builder.printDesigner.align.${a}`)}
                  </option>
                ))}
              </select>
            </div>
          </div>
        );

      case "document_title":
        return (
          <div className="space-y-2.5">
            <div className="space-y-1">
              <Label className="text-xs">{t("builder.printDesigner.inspector.title")}</Label>
              <Input
                value={block.title}
                className="h-8 text-xs"
                onChange={(e) => updateBlockAt(idx, { ...block, title: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("builder.printDesigner.inspector.badgeField")}</Label>
              {renderFieldSelect(block.badgeField ?? "", (val) =>
                updateBlockAt(idx, { ...block, badgeField: val }),
              )}
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs">{t("builder.printDesigner.inspector.metaFields")}</Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-6 px-2 text-xs"
                  disabled={block.metaFields.length >= 4}
                  onClick={() =>
                    updateBlockAt(idx, {
                      ...block,
                      metaFields: [
                        ...block.metaFields,
                        { label: "Field", fieldApiName: scalarFields[0]?.apiName ?? "" },
                      ],
                    })
                  }
                >
                  <Plus className="me-1 h-3 w-3" aria-hidden="true" />
                  <span>{t("builder.printDesigner.addItem")}</span>
                </Button>
              </div>
              {block.metaFields.map((item, itemIdx) => (
                <div
                  key={itemIdx}
                  className="space-y-1 rounded border border-border bg-muted/20 p-2"
                >
                  <div className="flex items-center gap-1">
                    <Input
                      value={item.label}
                      className="h-7 text-xs"
                      onChange={(e) => {
                        const next = block.metaFields.map((m, mi) =>
                          mi === itemIdx ? { ...m, label: e.target.value } : m,
                        );
                        updateBlockAt(idx, { ...block, metaFields: next });
                      }}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 w-7 p-0 text-destructive"
                      onClick={() =>
                        updateBlockAt(idx, {
                          ...block,
                          metaFields: block.metaFields.filter((_, mi) => mi !== itemIdx),
                        })
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                  {renderFieldSelect(item.fieldApiName, (val) => {
                    const next = block.metaFields.map((m, mi) =>
                      mi === itemIdx ? { ...m, fieldApiName: val } : m,
                    );
                    updateBlockAt(idx, { ...block, metaFields: next });
                  })}
                  <div className="grid grid-cols-2 gap-1">
                    <select
                      value={item.format ?? "plain"}
                      onChange={(e) => {
                        const next = block.metaFields.map((m, mi) =>
                          mi === itemIdx
                            ? { ...m, format: e.target.value as PrintDesignFieldFormat }
                            : m,
                        );
                        updateBlockAt(idx, { ...block, metaFields: next });
                      }}
                      className="flex h-7 w-full rounded-md border border-input bg-background px-2 text-xs"
                    >
                      {PRINT_DESIGN_FIELD_FORMATS.map((fmt) => (
                        <option key={fmt} value={fmt}>
                          {t(`builder.printDesigner.format.${fmt}`)}
                        </option>
                      ))}
                    </select>
                    <Input
                      value={item.currency ?? ""}
                      placeholder="SAR"
                      dir="ltr"
                      className="h-7 text-xs"
                      onChange={(e) => {
                        const next = block.metaFields.map((m, mi) =>
                          mi === itemIdx ? { ...m, currency: e.target.value } : m,
                        );
                        updateBlockAt(idx, { ...block, metaFields: next });
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        );

      case "field_grid":
        return (
          <div className="space-y-2.5">
            <div className="space-y-1">
              <Label className="text-xs">{t("builder.printDesigner.inspector.title")}</Label>
              <Input
                value={block.title ?? ""}
                className="h-8 text-xs"
                onChange={(e) => updateBlockAt(idx, { ...block, title: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("builder.printDesigner.inspector.columns")}</Label>
              <select
                value={String(block.columns)}
                onChange={(e) =>
                  updateBlockAt(idx, {
                    ...block,
                    columns: Number(e.target.value) as 1 | 2 | 3,
                  })
                }
                className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
              >
                {[1, 2, 3].map((n) => (
                  <option key={n} value={String(n)}>
                    {String(n)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs">{t("builder.printDesigner.inspector.items")}</Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-6 px-2 text-xs"
                  disabled={block.items.length >= 24}
                  onClick={() =>
                    updateBlockAt(idx, {
                      ...block,
                      items: [
                        ...block.items,
                        { label: "Field", fieldApiName: scalarFields[0]?.apiName ?? "" },
                      ],
                    })
                  }
                >
                  <Plus className="me-1 h-3 w-3" aria-hidden="true" />
                  <span>{t("builder.printDesigner.addItem")}</span>
                </Button>
              </div>
              {block.items.map((item, itemIdx) => (
                <div
                  key={itemIdx}
                  className="space-y-1 rounded border border-border bg-muted/20 p-2"
                >
                  <div className="flex items-center gap-1">
                    <Input
                      value={item.label}
                      className="h-7 text-xs"
                      onChange={(e) => {
                        const next = block.items.map((m, mi) =>
                          mi === itemIdx ? { ...m, label: e.target.value } : m,
                        );
                        updateBlockAt(idx, { ...block, items: next });
                      }}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 w-7 p-0 text-destructive"
                      onClick={() =>
                        updateBlockAt(idx, {
                          ...block,
                          items: block.items.filter((_, mi) => mi !== itemIdx),
                        })
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                  {renderFieldSelect(item.fieldApiName, (val) => {
                    const next = block.items.map((m, mi) =>
                      mi === itemIdx ? { ...m, fieldApiName: val } : m,
                    );
                    updateBlockAt(idx, { ...block, items: next });
                  })}
                  <div className="grid grid-cols-2 gap-1">
                    <select
                      value={item.format ?? "plain"}
                      onChange={(e) => {
                        const next = block.items.map((m, mi) =>
                          mi === itemIdx
                            ? { ...m, format: e.target.value as PrintDesignFieldFormat }
                            : m,
                        );
                        updateBlockAt(idx, { ...block, items: next });
                      }}
                      className="flex h-7 w-full rounded-md border border-input bg-background px-2 text-xs"
                    >
                      {PRINT_DESIGN_FIELD_FORMATS.map((fmt) => (
                        <option key={fmt} value={fmt}>
                          {t(`builder.printDesigner.format.${fmt}`)}
                        </option>
                      ))}
                    </select>
                    <Input
                      value={item.currency ?? ""}
                      placeholder="SAR"
                      dir="ltr"
                      className="h-7 text-xs"
                      onChange={(e) => {
                        const next = block.items.map((m, mi) =>
                          mi === itemIdx ? { ...m, currency: e.target.value } : m,
                        );
                        updateBlockAt(idx, { ...block, items: next });
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        );

      case "line_items_table": {
        const childOptions = childFieldsByRelation?.[block.relationField];
        return (
          <div className="space-y-2.5">
            <div className="space-y-1">
              <Label className="text-xs">{t("builder.printDesigner.inspector.title")}</Label>
              <Input
                value={block.title ?? ""}
                className="h-8 text-xs"
                onChange={(e) => updateBlockAt(idx, { ...block, title: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">
                {t("builder.printDesigner.inspector.relationField")}
              </Label>
              {renderFieldSelect(
                block.relationField,
                (val) => updateBlockAt(idx, { ...block, relationField: val }),
                "pd-line-items-relation-select",
                o2mFields,
              )}
            </div>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={block.showRowIndex}
                onChange={(e) => updateBlockAt(idx, { ...block, showRowIndex: e.target.checked })}
              />
              <span>{t("builder.printDesigner.inspector.showRowIndex")}</span>
            </label>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs">{t("builder.printDesigner.inspector.columns")}</Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-6 px-2 text-xs"
                  data-testid="pd-line-items-add-col"
                  disabled={block.columns.length >= 12}
                  onClick={() =>
                    updateBlockAt(idx, {
                      ...block,
                      columns: [
                        ...block.columns,
                        {
                          label: "Column",
                          fieldApiName: childOptions?.[0]?.apiName ?? "description",
                          align: "start",
                          format: "plain",
                        },
                      ],
                    })
                  }
                >
                  <Plus className="me-1 h-3 w-3" aria-hidden="true" />
                  <span>{t("builder.printDesigner.addColumn")}</span>
                </Button>
              </div>
              {block.columns.map((col, colIdx) => (
                <div
                  key={colIdx}
                  className="space-y-1 rounded border border-border bg-muted/20 p-2"
                >
                  <div className="flex items-center gap-1">
                    <Input
                      value={col.label}
                      data-testid={`pd-line-col-label-${colIdx}`}
                      className="h-7 text-xs"
                      onChange={(e) => {
                        const next = block.columns.map((c, ci) =>
                          ci === colIdx ? { ...c, label: e.target.value } : c,
                        );
                        updateBlockAt(idx, { ...block, columns: next });
                      }}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 w-7 p-0 text-destructive"
                      onClick={() =>
                        updateBlockAt(idx, {
                          ...block,
                          columns: block.columns.filter((_, ci) => ci !== colIdx),
                        })
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                  {childOptions && childOptions.length > 0 ? (
                    renderFieldSelect(
                      col.fieldApiName,
                      (val) => {
                        const next = block.columns.map((c, ci) =>
                          ci === colIdx ? { ...c, fieldApiName: val } : c,
                        );
                        updateBlockAt(idx, { ...block, columns: next });
                      },
                      `pd-line-col-field-${colIdx}`,
                      childOptions,
                    )
                  ) : (
                    <Input
                      value={col.fieldApiName}
                      dir="ltr"
                      data-testid={`pd-line-col-field-${colIdx}`}
                      placeholder="description"
                      className="h-7 font-mono text-xs"
                      onChange={(e) => {
                        const next = block.columns.map((c, ci) =>
                          ci === colIdx ? { ...c, fieldApiName: e.target.value } : c,
                        );
                        updateBlockAt(idx, { ...block, columns: next });
                      }}
                    />
                  )}
                  <div className="grid grid-cols-3 gap-1">
                    <select
                      value={col.align ?? "start"}
                      onChange={(e) => {
                        const next = block.columns.map((c, ci) =>
                          ci === colIdx ? { ...c, align: e.target.value as PrintDesignAlign } : c,
                        );
                        updateBlockAt(idx, { ...block, columns: next });
                      }}
                      className="flex h-7 w-full rounded-md border border-input bg-background px-1.5 text-xs"
                    >
                      {PRINT_DESIGN_ALIGNS.map((a) => (
                        <option key={a} value={a}>
                          {t(`builder.printDesigner.align.${a}`)}
                        </option>
                      ))}
                    </select>
                    <select
                      value={col.format ?? "plain"}
                      onChange={(e) => {
                        const next = block.columns.map((c, ci) =>
                          ci === colIdx
                            ? { ...c, format: e.target.value as PrintDesignFieldFormat }
                            : c,
                        );
                        updateBlockAt(idx, { ...block, columns: next });
                      }}
                      className="flex h-7 w-full rounded-md border border-input bg-background px-1.5 text-xs"
                    >
                      {PRINT_DESIGN_FIELD_FORMATS.map((fmt) => (
                        <option key={fmt} value={fmt}>
                          {t(`builder.printDesigner.format.${fmt}`)}
                        </option>
                      ))}
                    </select>
                    <Input
                      value={col.currency ?? ""}
                      placeholder="SAR"
                      dir="ltr"
                      className="h-7 text-xs"
                      onChange={(e) => {
                        const next = block.columns.map((c, ci) =>
                          ci === colIdx ? { ...c, currency: e.target.value } : c,
                        );
                        updateBlockAt(idx, { ...block, columns: next });
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      }

      case "totals_box":
        return (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs">{t("builder.printDesigner.inspector.rows")}</Label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-6 px-2 text-xs"
                data-testid="pd-totals-add-row"
                disabled={block.rows.length >= 10}
                onClick={() =>
                  updateBlockAt(idx, {
                    ...block,
                    rows: [
                      ...block.rows,
                      {
                        label: "Total",
                        fieldApiName: scalarFields[0]?.apiName ?? "total",
                        format: "money",
                        currency: "SAR",
                        highlight: false,
                      },
                    ],
                  })
                }
              >
                <Plus className="me-1 h-3 w-3" aria-hidden="true" />
                <span>{t("builder.printDesigner.addRow")}</span>
              </Button>
            </div>
            {block.rows.map((row, rowIdx) => (
              <div key={rowIdx} className="space-y-1 rounded border border-border bg-muted/20 p-2">
                <div className="flex items-center gap-1">
                  <Input
                    value={row.label}
                    data-testid={`pd-total-row-label-${rowIdx}`}
                    className="h-7 text-xs"
                    onChange={(e) => {
                      const next = block.rows.map((r, ri) =>
                        ri === rowIdx ? { ...r, label: e.target.value } : r,
                      );
                      updateBlockAt(idx, { ...block, rows: next });
                    }}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 w-7 p-0 text-destructive"
                    onClick={() =>
                      updateBlockAt(idx, {
                        ...block,
                        rows: block.rows.filter((_, ri) => ri !== rowIdx),
                      })
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </div>
                {renderFieldSelect(
                  row.fieldApiName,
                  (val) => {
                    const next = block.rows.map((r, ri) =>
                      ri === rowIdx ? { ...r, fieldApiName: val } : r,
                    );
                    updateBlockAt(idx, { ...block, rows: next });
                  },
                  `pd-total-row-field-${rowIdx}`,
                )}
                <div className="grid grid-cols-2 gap-1">
                  <select
                    value={row.format ?? "money"}
                    onChange={(e) => {
                      const next = block.rows.map((r, ri) =>
                        ri === rowIdx
                          ? { ...r, format: e.target.value as PrintDesignTotalFormat }
                          : r,
                      );
                      updateBlockAt(idx, { ...block, rows: next });
                    }}
                    className="flex h-7 w-full rounded-md border border-input bg-background px-2 text-xs"
                  >
                    {PRINT_DESIGN_TOTAL_FORMATS.map((fmt) => (
                      <option key={fmt} value={fmt}>
                        {t(`builder.printDesigner.format.${fmt}`)}
                      </option>
                    ))}
                  </select>
                  <Input
                    value={row.currency ?? ""}
                    placeholder="SAR"
                    dir="ltr"
                    className="h-7 text-xs"
                    onChange={(e) => {
                      const next = block.rows.map((r, ri) =>
                        ri === rowIdx ? { ...r, currency: e.target.value } : r,
                      );
                      updateBlockAt(idx, { ...block, rows: next });
                    }}
                  />
                </div>
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={Boolean(row.highlight)}
                    data-testid={`pd-total-row-highlight-${rowIdx}`}
                    onChange={(e) => {
                      const next = block.rows.map((r, ri) =>
                        ri === rowIdx ? { ...r, highlight: e.target.checked } : r,
                      );
                      updateBlockAt(idx, { ...block, rows: next });
                    }}
                  />
                  <span>{t("builder.printDesigner.inspector.highlight")}</span>
                </label>
              </div>
            ))}
          </div>
        );

      case "code_block":
        return (
          <div className="space-y-2.5">
            <div className="space-y-1">
              <Label className="text-xs">{t("builder.printDesigner.inspector.codeKind")}</Label>
              <select
                value={block.kind}
                data-testid="pd-code-kind-select"
                onChange={(e) =>
                  updateBlockAt(idx, { ...block, kind: e.target.value as PrintDesignCodeKind })
                }
                className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
              >
                {PRINT_DESIGN_CODE_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {t(`builder.printDesigner.codeKind.${k}`)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("builder.printDesigner.inspector.label")}</Label>
              <Input
                value={block.label ?? ""}
                className="h-8 text-xs"
                onChange={(e) => updateBlockAt(idx, { ...block, label: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("builder.printDesigner.inspector.valueField")}</Label>
              {renderFieldSelect(
                block.valueField,
                (val) => updateBlockAt(idx, { ...block, valueField: val }),
                "pd-code-value-field",
              )}
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("builder.printDesigner.inspector.align")}</Label>
              <select
                value={block.align}
                onChange={(e) =>
                  updateBlockAt(idx, { ...block, align: e.target.value as PrintDesignAlign })
                }
                className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
              >
                {PRINT_DESIGN_ALIGNS.map((a) => (
                  <option key={a} value={a}>
                    {t(`builder.printDesigner.align.${a}`)}
                  </option>
                ))}
              </select>
            </div>
            {block.kind === "zatcaQr" && (
              <div className="space-y-2 rounded border border-border bg-muted/20 p-2">
                <div className="space-y-1">
                  <Label className="text-xs">
                    {t("builder.printDesigner.inspector.sellerName")}
                  </Label>
                  <Input
                    value={block.sellerName ?? ""}
                    data-testid="pd-code-seller-name"
                    className="h-7 text-xs"
                    onChange={(e) => updateBlockAt(idx, { ...block, sellerName: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">
                    {t("builder.printDesigner.inspector.vatNumber")}
                  </Label>
                  <Input
                    value={block.vatNumber ?? ""}
                    dir="ltr"
                    data-testid="pd-code-vat-number"
                    className="h-7 font-mono text-xs"
                    onChange={(e) => updateBlockAt(idx, { ...block, vatNumber: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">{t("builder.printDesigner.inspector.vatField")}</Label>
                  {renderFieldSelect(
                    block.vatField ?? "",
                    (val) => updateBlockAt(idx, { ...block, vatField: val }),
                    "pd-code-vat-field",
                  )}
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">
                    {t("builder.printDesigner.inspector.timestampField")}
                  </Label>
                  {renderFieldSelect(
                    block.timestampField ?? "",
                    (val) => updateBlockAt(idx, { ...block, timestampField: val }),
                    "pd-code-timestamp-field",
                  )}
                </div>
              </div>
            )}
          </div>
        );

      case "text_block":
        return (
          <div className="space-y-2.5">
            <div className="space-y-1">
              <Label className="text-xs">{t("builder.printDesigner.inspector.title")}</Label>
              <Input
                value={block.title ?? ""}
                className="h-8 text-xs"
                onChange={(e) => updateBlockAt(idx, { ...block, title: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("builder.printDesigner.inspector.body")}</Label>
              <textarea
                rows={4}
                value={block.body}
                onChange={(e) => updateBlockAt(idx, { ...block, body: e.target.value })}
                className="w-full rounded-md border border-input bg-background p-2 text-xs shadow-xs"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("builder.printDesigner.inspector.tone")}</Label>
              <select
                value={block.tone}
                onChange={(e) =>
                  updateBlockAt(idx, { ...block, tone: e.target.value as PrintDesignTextTone })
                }
                className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
              >
                {PRINT_DESIGN_TEXT_TONES.map((tone) => (
                  <option key={tone} value={tone}>
                    {t(`builder.printDesigner.tone.${tone}`)}
                  </option>
                ))}
              </select>
            </div>
          </div>
        );

      case "signature_row":
        return (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs">
                {t("builder.printDesigner.inspector.signatureLabels")}
              </Label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-6 px-2 text-xs"
                disabled={block.labels.length >= 3}
                onClick={() =>
                  updateBlockAt(idx, {
                    ...block,
                    labels: [...block.labels, "Signature"],
                  })
                }
              >
                <Plus className="me-1 h-3 w-3" aria-hidden="true" />
                <span>{t("builder.printDesigner.addItem")}</span>
              </Button>
            </div>
            {block.labels.map((lbl, lblIdx) => (
              <div key={lblIdx} className="flex items-center gap-1">
                <Input
                  value={lbl}
                  className="h-7 text-xs"
                  onChange={(e) => {
                    const next = block.labels.map((l, li) => (li === lblIdx ? e.target.value : l));
                    updateBlockAt(idx, { ...block, labels: next });
                  }}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 w-7 p-0 text-destructive"
                  disabled={block.labels.length <= 1}
                  onClick={() =>
                    updateBlockAt(idx, {
                      ...block,
                      labels: block.labels.filter((_, li) => li !== lblIdx),
                    })
                  }
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>
            ))}
          </div>
        );

      case "divider":
        return (
          <div className="space-y-1">
            <Label className="text-xs">{t("builder.printDesigner.inspector.dividerStyle")}</Label>
            <select
              value={block.style}
              onChange={(e) =>
                updateBlockAt(idx, {
                  ...block,
                  style: e.target.value as PrintDesignDividerStyle,
                })
              }
              className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              {PRINT_DESIGN_DIVIDER_STYLES.map((st) => (
                <option key={st} value={st}>
                  {t(`builder.printDesigner.dividerStyle.${st}`)}
                </option>
              ))}
            </select>
          </div>
        );

      case "spacer":
        return (
          <div className="space-y-1">
            <Label className="text-xs">{t("builder.printDesigner.inspector.heightPx")}</Label>
            <Input
              type="number"
              min={8}
              max={96}
              value={block.heightPx}
              className="h-8 text-xs"
              onChange={(e) => {
                const parsed = Number.parseInt(e.target.value, 10);
                const clamped = Number.isFinite(parsed) ? Math.max(8, Math.min(96, parsed)) : 16;
                updateBlockAt(idx, { ...block, heightPx: clamped });
              }}
            />
          </div>
        );
    }
  };

  const activePreviewHtml =
    previewSource !== "sample" && realPreviewHtml ? realPreviewHtml : samplePreviewHtml;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12" data-testid="visual-print-designer">
      {/* Pane 1: Presets, Block Palette & Theme */}
      <div className="space-y-4 rounded-md border border-border p-3 lg:col-span-3">
        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t("builder.printDesigner.presetsTitle")}
          </h3>
          <div className="grid grid-cols-2 gap-1.5">
            {PRINT_DESIGN_PRESETS.map((presetId) => (
              <Button
                key={presetId}
                type="button"
                variant="outline"
                size="sm"
                className="h-8 justify-start px-2 text-xs"
                data-testid={`pd-preset-${presetId}`}
                onClick={() => applyPreset(presetId)}
              >
                {t(`builder.printDesigner.presets.${presetId}`)}
              </Button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t("builder.printDesigner.paletteTitle")}
          </h3>
          <div className="grid grid-cols-2 gap-1.5">
            {PRINT_DESIGN_BLOCK_TYPES.map((type) => (
              <Button
                key={type}
                type="button"
                variant="secondary"
                size="sm"
                className="h-7 justify-start px-2 text-xs"
                data-testid={`pd-add-${type}`}
                onClick={() => addBlock(type)}
              >
                <Plus className="me-1 h-3 w-3 shrink-0" aria-hidden="true" />
                <span className="truncate">{t(`builder.printDesigner.blocks.${type}`)}</span>
              </Button>
            ))}
          </div>
        </div>

        <div className="space-y-2.5 border-t border-border pt-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t("builder.printDesigner.themeTitle")}
          </h3>
          <div className="space-y-1">
            <Label htmlFor="pd-accent-hex" className="text-xs">
              {t("builder.printDesigner.accentColor")}
            </Label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label={t("builder.printDesigner.accentColor")}
                value={
                  /^#[0-9a-fA-F]{6}$/.test(design.theme.accentColor)
                    ? design.theme.accentColor
                    : "#1e40af"
                }
                data-testid="pd-theme-accent-color"
                onChange={(e) => updateTheme({ accentColor: e.target.value })}
                className="h-8 w-10 cursor-pointer rounded border border-input bg-background p-0.5"
              />
              <Input
                id="pd-accent-hex"
                dir="ltr"
                value={design.theme.accentColor}
                data-testid="pd-theme-accent-hex"
                className="h-8 font-mono text-xs"
                onChange={(e) => updateTheme({ accentColor: e.target.value })}
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="pd-font-scale" className="text-xs">
              {t("builder.printDesigner.fontScale")}
            </Label>
            <select
              id="pd-font-scale"
              value={design.theme.fontScale}
              data-testid="pd-theme-font-scale"
              onChange={(e) => updateTheme({ fontScale: e.target.value as PrintDesignFontScale })}
              className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              {PRINT_DESIGN_FONT_SCALES.map((scale) => (
                <option key={scale} value={scale}>
                  {t(`builder.printDesigner.fontScales.${scale}`)}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <Label htmlFor="pd-table-header" className="text-xs">
              {t("builder.printDesigner.tableHeaderStyle")}
            </Label>
            <select
              id="pd-table-header"
              value={design.theme.tableHeaderStyle}
              data-testid="pd-theme-table-header"
              onChange={(e) =>
                updateTheme({ tableHeaderStyle: e.target.value as PrintDesignTableHeaderStyle })
              }
              className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              {PRINT_DESIGN_TABLE_HEADER_STYLES.map((style) => (
                <option key={style} value={style}>
                  {t(`builder.printDesigner.tableHeaderStyles.${style}`)}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Pane 2: Block Order & Inspector */}
      <div className="flex flex-col space-y-3 rounded-md border border-border p-3 lg:col-span-4">
        <div className="space-y-1.5">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t("builder.printDesigner.blocksListTitle")}
          </h3>
          {design.blocks.length === 0 ? (
            <p className="rounded border border-dashed border-border p-3 text-center text-xs text-muted-foreground">
              {t("builder.printDesigner.emptyBlocks")}
            </p>
          ) : (
            <ul className="max-h-56 space-y-1 overflow-y-auto pe-1">
              {design.blocks.map((block, idx) => {
                const isSelected = idx === effectiveSelectedIndex;
                return (
                  <li
                    key={block.id}
                    data-testid={`pd-block-item-${idx}`}
                    className={`flex items-center justify-between gap-1 rounded border px-2 py-1 text-xs ${
                      isSelected
                        ? "border-primary bg-primary/10 font-medium"
                        : "border-border bg-background hover:bg-muted/40"
                    }`}
                  >
                    <button
                      type="button"
                      data-testid={`pd-select-${idx}`}
                      onClick={() => setSelectedIndex(idx)}
                      className="min-w-0 flex-1 truncate text-start"
                    >
                      {t(`builder.printDesigner.blocks.${block.type}`)}
                    </button>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 w-6 p-0"
                        disabled={idx === 0}
                        aria-label={t("builder.printDesigner.moveUp")}
                        data-testid={`pd-move-up-${idx}`}
                        onClick={() => moveBlock(idx, -1)}
                      >
                        <ArrowUp className="h-3 w-3" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 w-6 p-0"
                        disabled={idx === design.blocks.length - 1}
                        aria-label={t("builder.printDesigner.moveDown")}
                        data-testid={`pd-move-down-${idx}`}
                        onClick={() => moveBlock(idx, 1)}
                      >
                        <ArrowDown className="h-3 w-3" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 w-6 p-0"
                        aria-label={t("builder.printDesigner.duplicate")}
                        data-testid={`pd-duplicate-${idx}`}
                        onClick={() => duplicateBlock(idx)}
                      >
                        <Copy className="h-3 w-3" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 w-6 p-0 text-destructive hover:text-destructive"
                        aria-label={t("builder.printDesigner.remove")}
                        data-testid={`pd-delete-${idx}`}
                        onClick={() => removeBlock(idx)}
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex-1 space-y-2 border-t border-border pt-3" data-testid="pd-inspector">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {selectedBlock
              ? t("builder.printDesigner.inspectorTitle", {
                  block: t(`builder.printDesigner.blocks.${selectedBlock.type}`),
                })
              : t("builder.printDesigner.inspectorEmptyTitle")}
          </h3>
          {selectedBlock && effectiveSelectedIndex >= 0 ? (
            <div className="max-h-72 overflow-y-auto pe-1">
              {renderInspector(selectedBlock, effectiveSelectedIndex)}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              {t("builder.printDesigner.inspectorEmptyHint")}
            </p>
          )}
        </div>
      </div>

      {/* Pane 3: Live Preview */}
      <div className="flex flex-col space-y-2 rounded-md border border-border p-3 lg:col-span-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t("builder.printTemplates.livePreviewLabel")}
          </span>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              size="sm"
              variant={previewLang === "en" ? "default" : "outline"}
              className="h-7 px-2 text-xs"
              data-testid="pt-preview-lang-en"
              onClick={() => onPreviewLangChange("en")}
            >
              {t("builder.printTemplates.previewLangEn")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant={previewLang === "ar" ? "default" : "outline"}
              className="h-7 px-2 text-xs"
              data-testid="pt-preview-lang-ar"
              onClick={() => onPreviewLangChange("ar")}
            >
              {t("builder.printTemplates.previewLangAr")}
            </Button>
          </div>
        </div>

        <div className="space-y-1">
          <Label htmlFor="pd-preview-source" className="text-xs">
            {t("builder.printDesigner.previewSourceLabel")}
          </Label>
          <select
            id="pd-preview-source"
            value={previewSource}
            disabled={!canUseRealRecords && recordOptions.length === 0}
            data-testid="pd-preview-source-select"
            onChange={(e) => setPreviewSource(e.target.value)}
            className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
          >
            <option value="sample">{t("builder.printDesigner.sampleDataOption")}</option>
            {recordOptions.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
          {realPreviewLoading && (
            <p className="text-xs text-muted-foreground">
              {t("builder.printDesigner.loadingRealPreview")}
            </p>
          )}
          {(realPreviewFallback || recordLoadError) && (
            <p className="text-xs text-amber-600" data-testid="pd-preview-fallback-notice">
              {t("builder.printDesigner.previewFallbackNotice")}
            </p>
          )}
        </div>

        <iframe
          sandbox=""
          srcDoc={activePreviewHtml}
          title={t("builder.printTemplates.livePreviewTitle")}
          data-testid="pt-live-preview-iframe"
          className="min-h-[380px] w-full flex-1 rounded-md border border-border bg-white"
        />
      </div>
    </div>
  );
}
