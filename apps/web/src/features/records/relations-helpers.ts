import { type CatalogField, Decimal } from "@erp/shared";

export interface OneToManyRowState {
  localKey: string;
  id?: string;
  data: Record<string, unknown>;
  originalData?: Record<string, unknown>;
  deleted?: boolean;
  linked?: boolean;
  unlinked?: boolean;
  labels?: Record<string, string>;
}

export interface OneToManyDiffPayload {
  create?: Record<string, unknown>[];
  update?: Array<{ id: string; data: Record<string, unknown> }>;
  delete?: string[];
  link?: string[];
  unlink?: string[];
}

export interface ManyToManyChipItem {
  id: string;
  label: string;
}

export function buildOneToManyDiff(
  rows: readonly OneToManyRowState[],
  editableFields: readonly CatalogField[],
): OneToManyDiffPayload {
  const create: Record<string, unknown>[] = [];
  const update: Array<{ id: string; data: Record<string, unknown> }> = [];
  const del: string[] = [];
  const link: string[] = [];
  const unlink: string[] = [];

  for (const row of rows) {
    if (row.unlinked) {
      if (row.id) {
        unlink.push(row.id);
      }
      continue;
    }

    if (row.deleted) {
      if (row.id) {
        del.push(row.id);
      }
      continue;
    }

    if (!row.id) {
      const payload: Record<string, unknown> = {};
      for (const field of editableFields) {
        const val = row.data[field.apiName];
        if (val !== undefined && val !== "") {
          payload[field.apiName] = val;
        }
      }
      create.push(payload);
      continue;
    }

    if (row.linked) {
      link.push(row.id);
    }

    const orig = row.originalData ?? {};
    const changed: Record<string, unknown> = {};
    for (const field of editableFields) {
      const nextVal = row.data[field.apiName];
      const prevVal = orig[field.apiName];
      const normalizedNext = nextVal === undefined || nextVal === "" ? null : nextVal;
      const normalizedPrev = prevVal === undefined || prevVal === "" ? null : prevVal;
      if (normalizedNext !== normalizedPrev) {
        changed[field.apiName] = normalizedNext;
      }
    }
    if (Object.keys(changed).length > 0) {
      update.push({ id: row.id, data: changed });
    }
  }

  return {
    ...(create.length > 0 ? { create } : {}),
    ...(update.length > 0 ? { update } : {}),
    ...(del.length > 0 ? { delete: del } : {}),
    ...(link.length > 0 ? { link } : {}),
    ...(unlink.length > 0 ? { unlink } : {}),
  };
}

export function computeOneToManyColumnSum(
  rows: readonly Record<string, unknown>[],
  columnApiName: string,
  scale = 2,
): string {
  let acc = new Decimal(0);
  for (const row of rows) {
    const raw = row[columnApiName];
    if (raw === null || raw === undefined || raw === "") continue;
    try {
      const str = typeof raw === "string" || typeof raw === "number" ? raw : String(raw);
      acc = acc.add(new Decimal(str));
    } catch {
      // Skip non-numeric/partial input while typing
    }
  }
  return acc.toFixed(scale);
}

export function formatManyToManyChips(
  raw: unknown,
  maxVisible = 3,
): { visible: ManyToManyChipItem[]; overflow: number } {
  if (!Array.isArray(raw)) {
    return { visible: [], overflow: 0 };
  }
  const items: ManyToManyChipItem[] = [];
  for (const item of raw) {
    if (
      typeof item === "object" &&
      item !== null &&
      "id" in item &&
      "label" in item &&
      typeof (item as { id: unknown }).id === "string" &&
      typeof (item as { label: unknown }).label === "string"
    ) {
      items.push({
        id: (item as { id: string }).id,
        label: (item as { label: string }).label,
      });
    }
  }
  if (items.length <= maxVisible) {
    return { visible: items, overflow: 0 };
  }
  return {
    visible: items.slice(0, maxVisible),
    overflow: items.length - maxVisible,
  };
}

export function formatOneToManyCount(raw: unknown): number {
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) {
    return Math.trunc(raw);
  }
  if (Array.isArray(raw)) {
    return raw.length;
  }
  return 0;
}
