export const warehouseOverviewCss = `
* { box-sizing: border-box; }
.wo-app {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  padding: 1rem;
  min-height: 100%;
  background: var(--sm-bg, #f8fafc);
  color: var(--sm-fg, #0f172a);
  font-family: system-ui, -apple-system, sans-serif;
}
.wo-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}
.wo-title-group {
  display: flex;
  align-items: center;
  gap: 0.625rem;
}
.wo-title {
  margin: 0;
  font-size: 1.2rem;
  font-weight: 700;
}
.wo-badge {
  font-size: 0.75rem;
  font-weight: 600;
  padding: 0.2rem 0.6rem;
  border-radius: 9999px;
  border: 1px solid var(--sm-border, #e2e8f0);
  background: var(--sm-card, #ffffff);
  color: var(--sm-muted-fg, #64748b);
}
.wo-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}
.wo-search {
  min-width: 220px;
  padding: 0.45rem 0.75rem;
  border: 1px solid var(--sm-border, #cbd5e1);
  border-radius: 0.5rem;
  font-size: 0.875rem;
  background: var(--sm-card, #ffffff);
  color: inherit;
}
.wo-btn {
  padding: 0.45rem 0.8rem;
  border: 1px solid var(--sm-border, #cbd5e1);
  border-radius: 0.5rem;
  background: var(--sm-card, #ffffff);
  color: inherit;
  font-size: 0.82rem;
  font-weight: 600;
  cursor: pointer;
}
.wo-btn:hover {
  border-color: var(--sm-primary, #10b981);
}
.wo-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.wo-btn-primary {
  padding: 0.45rem 0.85rem;
  border: none;
  border-radius: 0.5rem;
  background: var(--sm-primary, #10b981);
  color: #ffffff;
  font-size: 0.82rem;
  font-weight: 600;
  cursor: pointer;
}
.wo-btn-primary:hover {
  opacity: 0.92;
}
.wo-btn-primary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.wo-error {
  padding: 0.65rem 0.875rem;
  border-radius: 0.5rem;
  border: 1px solid #fecaca;
  background: #fef2f2;
  color: #991b1b;
  font-size: 0.85rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}
.wo-kpi-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(145px, 1fr));
  gap: 0.625rem;
}
.wo-kpi-card {
  background: var(--sm-card, #ffffff);
  border: 1px solid var(--sm-border, #e2e8f0);
  border-radius: 0.625rem;
  padding: 0.75rem 0.875rem;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  text-align: start;
  cursor: pointer;
  color: inherit;
}
.wo-kpi-card:hover {
  border-color: var(--sm-primary, #10b981);
}
.wo-kpi-card.active {
  border-color: var(--sm-primary, #10b981);
  box-shadow: 0 0 0 2px rgba(16, 185, 129, 0.16);
}
.wo-kpi-label {
  font-size: 0.72rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--sm-muted-fg, #64748b);
  font-weight: 600;
}
.wo-kpi-val {
  font-size: 1.2rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.wo-kpi-late { color: #b91c1c; }
.wo-kpi-ready { color: #047857; }
.wo-kpi-waiting { color: #b45309; }
.wo-kpi-backorder { color: #6d28d9; }
.wo-warehouse-group {
  display: flex;
  flex-direction: column;
  gap: 0.625rem;
}
.wo-warehouse-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding-block-end: 0.35rem;
  border-bottom: 1px solid var(--sm-border, #e2e8f0);
}
.wo-warehouse-title {
  margin: 0;
  font-size: 0.98rem;
  font-weight: 700;
  display: flex;
  align-items: center;
  gap: 0.5rem;
}
.wo-warehouse-code {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.75rem;
  padding: 0.12rem 0.45rem;
  border-radius: 0.35rem;
  background: rgba(16, 185, 129, 0.12);
  color: #047857;
}
.wo-cards-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(290px, 1fr));
  gap: 0.875rem;
}
.wo-op-card {
  background: var(--sm-card, #ffffff);
  border: 1px solid var(--sm-border, #e2e8f0);
  border-inline-start: 4px solid #10b981;
  border-radius: 0.75rem;
  padding: 0.95rem 1rem;
  display: flex;
  flex-direction: column;
  gap: 0.8rem;
  transition: box-shadow 0.15s ease, border-color 0.15s ease;
}
.wo-op-card:hover {
  box-shadow: 0 4px 12px rgba(15, 23, 42, 0.06);
}
.wo-op-card.selected {
  border-color: var(--sm-primary, #10b981);
  box-shadow: 0 0 0 2px rgba(16, 185, 129, 0.16);
}
.wo-op-card.tone-receipt { border-inline-start-color: #10b981; }
.wo-op-card.tone-delivery { border-inline-start-color: #0284c7; }
.wo-op-card.tone-internal { border-inline-start-color: #8b5cf6; }
.wo-op-card.tone-manufacturing { border-inline-start-color: #f59e0b; }
.wo-op-card.tone-returns { border-inline-start-color: #ef4444; }
.wo-op-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.5rem;
}
.wo-op-name {
  margin: 0;
  font-size: 0.98rem;
  font-weight: 700;
}
.wo-op-meta {
  font-size: 0.75rem;
  color: var(--sm-muted-fg, #64748b);
  margin-block-start: 0.15rem;
}
.wo-op-code {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.72rem;
  font-weight: 700;
  padding: 0.15rem 0.45rem;
  border-radius: 0.35rem;
  background: var(--sm-muted, #f1f5f9);
  color: var(--sm-muted-fg, #475569);
  white-space: nowrap;
}
.wo-op-metrics {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.45rem;
}
.wo-metric-btn {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.4rem;
  padding: 0.45rem 0.65rem;
  border: 1px solid var(--sm-border, #e2e8f0);
  border-radius: 0.5rem;
  background: var(--sm-bg, #f8fafc);
  color: inherit;
  font-size: 0.8rem;
  cursor: pointer;
}
.wo-metric-btn:hover {
  border-color: var(--sm-primary, #10b981);
}
.wo-metric-btn.active {
  background: rgba(16, 185, 129, 0.12);
  border-color: #10b981;
  font-weight: 700;
}
.wo-metric-count {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.wo-metric-count.late { color: #b91c1c; }
.wo-metric-count.ready { color: #047857; }
.wo-metric-count.waiting { color: #b45309; }
.wo-metric-count.backorder { color: #6d28d9; }
.wo-op-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding-block-start: 0.35rem;
  border-top: 1px solid var(--sm-border, #e2e8f0);
}
.wo-panel {
  background: var(--sm-card, #ffffff);
  border: 1px solid var(--sm-border, #e2e8f0);
  border-radius: 0.75rem;
  overflow: hidden;
}
.wo-panel-header {
  padding: 0.75rem 1rem;
  border-bottom: 1px solid var(--sm-border, #e2e8f0);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}
.wo-panel-title {
  font-size: 0.92rem;
  font-weight: 700;
  display: flex;
  align-items: center;
  gap: 0.5rem;
}
.wo-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
}
.wo-pill {
  padding: 0.25rem 0.65rem;
  border-radius: 9999px;
  border: 1px solid var(--sm-border, #cbd5e1);
  background: var(--sm-card, #ffffff);
  color: var(--sm-muted-fg, #475569);
  font-size: 0.76rem;
  font-weight: 600;
  cursor: pointer;
}
.wo-pill.active {
  background: var(--sm-primary, #10b981);
  border-color: var(--sm-primary, #10b981);
  color: #ffffff;
}
.wo-table-wrap {
  width: 100%;
  overflow-x: auto;
}
.wo-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.84rem;
}
.wo-table th {
  text-align: start;
  padding: 0.65rem 0.75rem;
  font-size: 0.73rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: var(--sm-muted-fg, #64748b);
  border-bottom: 1px solid var(--sm-border, #e2e8f0);
  background: var(--sm-muted, #f1f5f9);
  white-space: nowrap;
}
.wo-table td {
  padding: 0.55rem 0.75rem;
  border-bottom: 1px solid var(--sm-border, #e2e8f0);
  vertical-align: middle;
}
.wo-table tr:last-child td {
  border-bottom: none;
}
.wo-table tr:hover td {
  background: var(--sm-muted, rgba(148, 163, 184, 0.08));
}
.wo-status-tag {
  display: inline-block;
  font-size: 0.72rem;
  font-weight: 600;
  padding: 0.14rem 0.5rem;
  border-radius: 9999px;
  text-transform: capitalize;
  white-space: nowrap;
}
.wo-st-draft { background: rgba(100, 116, 139, 0.14); color: #475569; }
.wo-st-waiting { background: rgba(245, 158, 11, 0.16); color: #b45309; }
.wo-st-ready { background: rgba(16, 185, 129, 0.14); color: #047857; }
.wo-st-done { background: rgba(14, 165, 233, 0.14); color: #0369a1; }
.wo-st-cancelled { background: rgba(239, 68, 68, 0.14); color: #b91c1c; }
.wo-late-flag {
  font-size: 0.68rem;
  font-weight: 700;
  padding: 0.12rem 0.4rem;
  border-radius: 0.3rem;
  background: #fee2e2;
  color: #b91c1c;
  margin-inline-start: 0.35rem;
}
.wo-bo-flag {
  font-size: 0.68rem;
  font-weight: 700;
  padding: 0.12rem 0.4rem;
  border-radius: 0.3rem;
  background: #ede9fe;
  color: #6d28d9;
  margin-inline-start: 0.35rem;
}
.wo-quick-form {
  padding: 0.875rem 1rem;
  border: 1px solid var(--sm-border, #e2e8f0);
  border-radius: 0.75rem;
  background: var(--sm-card, #ffffff);
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
.wo-form-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 0.625rem;
}
.wo-field {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}
.wo-field label {
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--sm-muted-fg, #475569);
}
.wo-input,
.wo-select {
  padding: 0.45rem 0.65rem;
  border: 1px solid var(--sm-border, #cbd5e1);
  border-radius: 0.5rem;
  background: var(--sm-bg, #ffffff);
  color: inherit;
  font-size: 0.85rem;
}
.wo-empty {
  text-align: center;
  padding: 2rem 1rem;
  color: var(--sm-muted-fg, #64748b);
  font-size: 0.9rem;
}
`.trim();

export const warehouseOverviewHtml = `<div id="warehouse-overview-root"></div>`;

export const warehouseOverviewTsx = `
type PickingBucket = "all" | "ready" | "waiting" | "late" | "backorder" | "done" | "cancelled";

interface RelationValue {
  id?: string;
  name?: string;
  code?: string;
}

interface WarehouseRow {
  id: string;
  code?: string;
  name?: string;
  city?: string;
  is_active?: boolean;
}

interface OperationTypeRow {
  id: string;
  code?: string;
  name?: string;
  operation_code?: string;
  type?: string;
  warehouse_id?: string | RelationValue | null;
  default_src_location_id?: string | RelationValue | null;
  default_dst_location_id?: string | RelationValue | null;
  sequence_prefix?: string;
  backorder_policy?: string;
}

interface StockPickingRow {
  id: string;
  name?: string;
  reference?: string;
  picking_number?: string;
  origin?: string;
  status?: string;
  scheduled_date?: string | null;
  operation_type_id?: string | RelationValue | null;
  warehouse_id?: string | RelationValue | null;
  backorder_id?: string | RelationValue | null;
  src_location_id?: string | RelationValue | null;
  dst_location_id?: string | RelationValue | null;
}

interface OpCounts {
  ready: number;
  waiting: number;
  late: number;
  backorder: number;
  totalOpen: number;
}

const BUCKET_FILTERS: readonly PickingBucket[] = [
  "all",
  "ready",
  "waiting",
  "late",
  "backorder",
  "done",
  "cancelled",
];

function extractRelationId(value: string | RelationValue | null | undefined): string | null {
  if (!value) return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (typeof value === "object" && typeof value.id === "string") {
    const trimmed = value.id.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return null;
}

function getTodayIso(): string {
  const now = new Date();
  const y = String(now.getFullYear());
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return y + "-" + m + "-" + d;
}

function normalizeStatus(raw: string | undefined | null): string {
  return String(raw ?? "").trim().toLowerCase();
}

function normalizeDateKey(raw: string | null | undefined): string {
  if (!raw) return "";
  const trimmed = String(raw).trim();
  return trimmed.length >= 10 ? trimmed.slice(0, 10) : trimmed;
}

function isPickingLate(p: StockPickingRow, today: string): boolean {
  const st = normalizeStatus(p.status);
  if (st !== "draft" && st !== "waiting" && st !== "ready") return false;
  const dateKey = normalizeDateKey(p.scheduled_date);
  return dateKey.length === 10 && dateKey < today;
}

function isPickingBackorder(p: StockPickingRow): boolean {
  const st = normalizeStatus(p.status);
  if (st === "done" || st === "cancelled") return false;
  return extractRelationId(p.backorder_id) !== null;
}

function getPickingLabel(p: StockPickingRow): string {
  const candidate = String(p.name ?? p.reference ?? p.picking_number ?? "").trim();
  return candidate.length > 0 ? candidate : p.id;
}

function getOperationTone(op: OperationTypeRow): string {
  const raw = String(op.operation_code ?? op.type ?? op.code ?? op.name ?? "").toLowerCase();
  if (raw.includes("in") || raw.includes("receipt") || raw.includes("qc")) return "tone-receipt";
  if (raw.includes("out") || raw.includes("deliv") || raw.includes("pack") || raw.includes("pick")) {
    return "tone-delivery";
  }
  if (raw.includes("int")) return "tone-internal";
  if (raw.includes("mfg") || raw.includes("prod")) return "tone-manufacturing";
  if (raw.includes("ret")) return "tone-returns";
  return "";
}

function formatBucketLabel(bucket: PickingBucket): string {
  if (bucket === "all") return "All";
  if (bucket === "backorder") return "Backorders";
  return bucket.charAt(0).toUpperCase() + bucket.slice(1);
}

function statusClass(status: string | undefined): string {
  const st = normalizeStatus(status);
  if (st === "waiting" || st === "ready" || st === "done" || st === "cancelled") {
    return "wo-status-tag wo-st-" + st;
  }
  return "wo-status-tag wo-st-draft";
}

const { h, Fragment, mount, useState, useEffect, useMemo } = sm.ui;

function WarehouseOverviewApp() {
  const [warehouses, setWarehouses] = useState<WarehouseRow[]>([]);
  const [operationTypes, setOperationTypes] = useState<OperationTypeRow[]>([]);
  const [pickings, setPickings] = useState<StockPickingRow[]>([]);
  const [selectedOpId, setSelectedOpId] = useState<string | null>(null);
  const [bucketFilter, setBucketFilter] = useState<PickingBucket>("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showQuickCreate, setShowQuickCreate] = useState(false);
  const [draftOpId, setDraftOpId] = useState("");
  const [draftOrigin, setDraftOrigin] = useState("");
  const [draftDate, setDraftDate] = useState(getTodayIso());
  const [creating, setCreating] = useState(false);

  const today = useMemo(() => getTodayIso(), []);

  async function loadAll() {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [whRes, opRes, pkRes] = await Promise.all([
        sm.data.list("warehouse", { limit: 100, sort: "code" }),
        sm.data.list("operation_type", { limit: 200, sort: "code" }),
        sm.data.list("stock_picking", { limit: 200, sort: "-scheduled_date" }),
      ]);
      const whRows = Array.isArray(whRes?.data) ? (whRes.data as WarehouseRow[]) : [];
      const opRows = Array.isArray(opRes?.data) ? (opRes.data as OperationTypeRow[]) : [];
      const pkRows = Array.isArray(pkRes?.data) ? (pkRes.data as StockPickingRow[]) : [];
      setWarehouses(whRows);
      setOperationTypes(opRows);
      setPickings(pkRows);
      setDraftOpId((prev) => {
        if (prev && opRows.some((op) => op.id === prev)) return prev;
        return opRows[0]?.id ?? "";
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to load warehouse overview";
      setErrorMsg(msg);
      void sm.ui.toast(msg, "error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  const warehouseMap = useMemo(() => {
    const map: Record<string, WarehouseRow> = {};
    for (const wh of warehouses) {
      map[wh.id] = wh;
    }
    return map;
  }, [warehouses]);

  const opMap = useMemo(() => {
    const map: Record<string, OperationTypeRow> = {};
    for (const op of operationTypes) {
      map[op.id] = op;
    }
    return map;
  }, [operationTypes]);

  const countsByOp = useMemo(() => {
    const map: Record<string, OpCounts> = {};
    for (const op of operationTypes) {
      map[op.id] = { ready: 0, waiting: 0, late: 0, backorder: 0, totalOpen: 0 };
    }
    for (const pk of pickings) {
      const opId = extractRelationId(pk.operation_type_id);
      if (!opId) continue;
      if (!map[opId]) {
        map[opId] = { ready: 0, waiting: 0, late: 0, backorder: 0, totalOpen: 0 };
      }
      const bucket = map[opId];
      const st = normalizeStatus(pk.status);
      if (st === "ready") bucket.ready += 1;
      if (st === "waiting") bucket.waiting += 1;
      if (isPickingLate(pk, today)) bucket.late += 1;
      if (isPickingBackorder(pk)) bucket.backorder += 1;
      if (st !== "done" && st !== "cancelled") bucket.totalOpen += 1;
    }
    return map;
  }, [operationTypes, pickings, today]);

  const totals = useMemo(() => {
    let ready = 0;
    let waiting = 0;
    let late = 0;
    let backorder = 0;
    for (const pk of pickings) {
      const st = normalizeStatus(pk.status);
      if (st === "ready") ready += 1;
      if (st === "waiting") waiting += 1;
      if (isPickingLate(pk, today)) late += 1;
      if (isPickingBackorder(pk)) backorder += 1;
    }
    return { ready, waiting, late, backorder };
  }, [pickings, today]);

  const groupedWarehouses = useMemo(() => {
    const groups: Record<string, { id: string; label: string; code: string; ops: OperationTypeRow[] }> = {};
    for (const wh of warehouses) {
      groups[wh.id] = {
        id: wh.id,
        label: String(wh.name ?? wh.code ?? wh.id),
        code: String(wh.code ?? ""),
        ops: [],
      };
    }
    for (const op of operationTypes) {
      const whId = extractRelationId(op.warehouse_id) ?? "__unassigned__";
      if (!groups[whId]) {
        const wh = warehouseMap[whId];
        groups[whId] = {
          id: whId,
          label: wh ? String(wh.name ?? wh.code ?? wh.id) : "Unassigned Warehouse",
          code: wh ? String(wh.code ?? "") : "GLOBAL",
          ops: [],
        };
      }
      groups[whId].ops.push(op);
    }
    return Object.values(groups).filter((g) => g.ops.length > 0);
  }, [warehouses, operationTypes, warehouseMap]);

  const filteredPickings = useMemo(() => {
    const q = search.trim().toLowerCase();
    return pickings.filter((pk) => {
      if (selectedOpId && extractRelationId(pk.operation_type_id) !== selectedOpId) {
        return false;
      }
      const st = normalizeStatus(pk.status);
      if (bucketFilter === "ready" && st !== "ready") return false;
      if (bucketFilter === "waiting" && st !== "waiting") return false;
      if (bucketFilter === "done" && st !== "done") return false;
      if (bucketFilter === "cancelled" && st !== "cancelled") return false;
      if (bucketFilter === "late" && !isPickingLate(pk, today)) return false;
      if (bucketFilter === "backorder" && !isPickingBackorder(pk)) return false;
      if (q) {
        const label = getPickingLabel(pk).toLowerCase();
        const origin = String(pk.origin ?? "").toLowerCase();
        const statusText = st;
        if (!label.includes(q) && !origin.includes(q) && !statusText.includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [pickings, selectedOpId, bucketFilter, search, today]);

  function openDrilldown(opId: string | null, bucket: PickingBucket) {
    setSelectedOpId((prev) => (opId !== null && prev === opId && bucketFilter === bucket ? null : opId));
    setBucketFilter(bucket);
  }

  function openQuickCreateForOp(opId: string) {
    setDraftOpId(opId);
    setDraftOrigin("");
    setDraftDate(getTodayIso());
    setShowQuickCreate(true);
  }

  async function handleQuickCreate() {
    if (creating || !draftOpId) return;
    const op = opMap[draftOpId];
    if (!op) {
      void sm.ui.toast("Please select a valid operation type", "error");
      return;
    }
    setCreating(true);
    setErrorMsg(null);
    try {
      const payload: Record<string, string | null> = {
        operation_type_id: op.id,
        status: "draft",
        scheduled_date: draftDate || getTodayIso(),
      };
      const whId = extractRelationId(op.warehouse_id);
      if (whId) payload.warehouse_id = whId;
      const srcId = extractRelationId(op.default_src_location_id);
      if (srcId) payload.src_location_id = srcId;
      const dstId = extractRelationId(op.default_dst_location_id);
      if (dstId) payload.dst_location_id = dstId;
      if (draftOrigin.trim().length > 0) payload.origin = draftOrigin.trim();

      await sm.data.create("stock_picking", payload);
      void sm.ui.toast("Draft transfer created for " + String(op.name ?? op.code ?? op.id), "success");
      setShowQuickCreate(false);
      setDraftOrigin("");
      setSelectedOpId(op.id);
      setBucketFilter("all");
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to create transfer";
      setErrorMsg(msg);
      void sm.ui.toast(msg, "error");
    } finally {
      setCreating(false);
    }
  }

  const selectedOp = selectedOpId ? opMap[selectedOpId] ?? null : null;

  return (
    <Fragment>
      <div className="wo-app">
        <header className="wo-header">
          <div className="wo-title-group">
            <h1 className="wo-title">Warehouse Overview</h1>
            <span className="wo-badge">
              {warehouses.length + " warehouses · " + operationTypes.length + " operations"}
            </span>
          </div>
          <div className="wo-controls">
            <input
              type="search"
              className="wo-search"
              placeholder="Search transfer, origin, status..."
              value={search}
              onInput={(e: Event) => setSearch((e.target as HTMLInputElement).value)}
            />
            <button
              type="button"
              className="wo-btn-primary"
              disabled={operationTypes.length === 0}
              onClick={() => setShowQuickCreate((prev) => !prev)}
            >
              {showQuickCreate ? "Close Form" : "+ Quick Transfer"}
            </button>
            <button
              type="button"
              className="wo-btn"
              disabled={loading}
              onClick={() => void loadAll()}
            >
              {loading ? "Refreshing..." : "Refresh"}
            </button>
          </div>
        </header>

        {errorMsg ? (
          <div className="wo-error" role="alert">
            <span>{errorMsg}</span>
            <button type="button" className="wo-btn" onClick={() => setErrorMsg(null)}>Dismiss</button>
          </div>
        ) : null}

        {showQuickCreate ? (
          <section className="wo-quick-form">
            <div className="wo-panel-title">Quick Create Transfer</div>
            <div className="wo-form-grid">
              <div className="wo-field">
                <label>Operation Type</label>
                <select
                  className="wo-select"
                  value={draftOpId}
                  onChange={(e: Event) => setDraftOpId((e.target as HTMLSelectElement).value)}
                >
                  {operationTypes.map((op) => (
                    <option key={op.id} value={op.id}>
                      {String(op.code ? op.code + " — " : "") + String(op.name ?? op.id)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="wo-field">
                <label>Scheduled Date</label>
                <input
                  type="date"
                  className="wo-input"
                  value={draftDate}
                  onInput={(e: Event) => setDraftDate((e.target as HTMLInputElement).value)}
                />
              </div>
              <div className="wo-field">
                <label>Source Document / Origin</label>
                <input
                  type="text"
                  className="wo-input"
                  placeholder="e.g. PO-0001 or SO-0042"
                  value={draftOrigin}
                  onInput={(e: Event) => setDraftOrigin((e.target as HTMLInputElement).value)}
                />
              </div>
            </div>
            <div className="wo-controls">
              <button
                type="button"
                className="wo-btn-primary"
                disabled={creating || !draftOpId}
                onClick={() => void handleQuickCreate()}
              >
                {creating ? "Creating..." : "Create Draft Transfer"}
              </button>
              <button
                type="button"
                className="wo-btn"
                disabled={creating}
                onClick={() => setShowQuickCreate(false)}
              >
                Cancel
              </button>
            </div>
          </section>
        ) : null}

        <div className="wo-kpi-grid">
          <button
            type="button"
            className={"wo-kpi-card" + (selectedOpId === null && bucketFilter === "all" ? " active" : "")}
            onClick={() => openDrilldown(null, "all")}
          >
            <span className="wo-kpi-label">Total Transfers</span>
            <span className="wo-kpi-val">{pickings.length}</span>
          </button>
          <button
            type="button"
            className={"wo-kpi-card" + (bucketFilter === "ready" && selectedOpId === null ? " active" : "")}
            onClick={() => openDrilldown(null, "ready")}
          >
            <span className="wo-kpi-label">Ready</span>
            <span className="wo-kpi-val wo-kpi-ready">{totals.ready}</span>
          </button>
          <button
            type="button"
            className={"wo-kpi-card" + (bucketFilter === "waiting" && selectedOpId === null ? " active" : "")}
            onClick={() => openDrilldown(null, "waiting")}
          >
            <span className="wo-kpi-label">Waiting</span>
            <span className="wo-kpi-val wo-kpi-waiting">{totals.waiting}</span>
          </button>
          <button
            type="button"
            className={"wo-kpi-card" + (bucketFilter === "late" && selectedOpId === null ? " active" : "")}
            onClick={() => openDrilldown(null, "late")}
          >
            <span className="wo-kpi-label">Late</span>
            <span className="wo-kpi-val wo-kpi-late">{totals.late}</span>
          </button>
          <button
            type="button"
            className={"wo-kpi-card" + (bucketFilter === "backorder" && selectedOpId === null ? " active" : "")}
            onClick={() => openDrilldown(null, "backorder")}
          >
            <span className="wo-kpi-label">Backorders</span>
            <span className="wo-kpi-val wo-kpi-backorder">{totals.backorder}</span>
          </button>
        </div>

        {loading && operationTypes.length === 0 ? (
          <div className="wo-empty">Loading warehouse operations...</div>
        ) : groupedWarehouses.length === 0 ? (
          <div className="wo-empty">
            No operation types configured yet. Run the Initialize Warehouse action to provision default operations.
          </div>
        ) : (
          groupedWarehouses.map((group) => (
            <section key={group.id} className="wo-warehouse-group">
              <div className="wo-warehouse-header">
                <h2 className="wo-warehouse-title">
                  {group.code ? <span className="wo-warehouse-code">{group.code}</span> : null}
                  <span>{group.label}</span>
                </h2>
                <span className="wo-op-meta">{group.ops.length + " operation types"}</span>
              </div>
              <div className="wo-cards-grid">
                {group.ops.map((op) => {
                  const counts = countsByOp[op.id] ?? { ready: 0, waiting: 0, late: 0, backorder: 0, totalOpen: 0 };
                  const isSelected = selectedOpId === op.id;
                  const cardClass = "wo-op-card " + getOperationTone(op) + (isSelected ? " selected" : "");
                  return (
                    <article key={op.id} className={cardClass}>
                      <div className="wo-op-top">
                        <div>
                          <h3 className="wo-op-name">{op.name ?? op.code ?? op.id}</h3>
                          <div className="wo-op-meta">
                            {counts.totalOpen + " open · Policy: " + String(op.backorder_policy ?? "ask")}
                          </div>
                        </div>
                        {op.code ? <span className="wo-op-code">{op.code}</span> : null}
                      </div>

                      <div className="wo-op-metrics">
                        <button
                          type="button"
                          className={"wo-metric-btn" + (isSelected && bucketFilter === "ready" ? " active" : "")}
                          onClick={() => openDrilldown(op.id, "ready")}
                        >
                          <span>Ready</span>
                          <span className="wo-metric-count ready">{counts.ready}</span>
                        </button>
                        <button
                          type="button"
                          className={"wo-metric-btn" + (isSelected && bucketFilter === "waiting" ? " active" : "")}
                          onClick={() => openDrilldown(op.id, "waiting")}
                        >
                          <span>Waiting</span>
                          <span className="wo-metric-count waiting">{counts.waiting}</span>
                        </button>
                        <button
                          type="button"
                          className={"wo-metric-btn" + (isSelected && bucketFilter === "late" ? " active" : "")}
                          onClick={() => openDrilldown(op.id, "late")}
                        >
                          <span>Late</span>
                          <span className="wo-metric-count late">{counts.late}</span>
                        </button>
                        <button
                          type="button"
                          className={"wo-metric-btn" + (isSelected && bucketFilter === "backorder" ? " active" : "")}
                          onClick={() => openDrilldown(op.id, "backorder")}
                        >
                          <span>Backorders</span>
                          <span className="wo-metric-count backorder">{counts.backorder}</span>
                        </button>
                      </div>

                      <div className="wo-op-footer">
                        <button
                          type="button"
                          className="wo-btn"
                          onClick={() => openDrilldown(op.id, "all")}
                        >
                          View All
                        </button>
                        <button
                          type="button"
                          className="wo-btn-primary"
                          onClick={() => openQuickCreateForOp(op.id)}
                        >
                          + Transfer
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))
        )}

        <section className="wo-panel">
          <div className="wo-panel-header">
            <div className="wo-panel-title">
              <span>
                {selectedOp
                  ? String(selectedOp.name ?? selectedOp.code ?? selectedOp.id) + " Transfers"
                  : "All Transfers"}
              </span>
              <span className="wo-badge">{filteredPickings.length}</span>
              {selectedOp ? (
                <button
                  type="button"
                  className="wo-btn"
                  onClick={() => setSelectedOpId(null)}
                >
                  Clear Operation Filter
                </button>
              ) : null}
            </div>
            <div className="wo-pills">
              {BUCKET_FILTERS.map((bucket) => (
                <button
                  key={bucket}
                  type="button"
                  className={"wo-pill" + (bucketFilter === bucket ? " active" : "")}
                  onClick={() => setBucketFilter(bucket)}
                >
                  {formatBucketLabel(bucket)}
                </button>
              ))}
            </div>
          </div>
          <div className="wo-table-wrap">
            <table className="wo-table">
              <thead>
                <tr>
                  <th>Reference</th>
                  <th>Operation</th>
                  <th>Warehouse</th>
                  <th>Scheduled</th>
                  <th>Origin</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {loading && pickings.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="wo-empty">Loading transfers...</td>
                  </tr>
                ) : filteredPickings.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="wo-empty">No transfers match the active filter.</td>
                  </tr>
                ) : (
                  filteredPickings.map((pk) => {
                    const opId = extractRelationId(pk.operation_type_id);
                    const whId = extractRelationId(pk.warehouse_id);
                    const op = opId ? opMap[opId] : undefined;
                    const wh = whId ? warehouseMap[whId] : undefined;
                    const late = isPickingLate(pk, today);
                    const bo = isPickingBackorder(pk);
                    return (
                      <tr key={pk.id}>
                        <td>
                          <strong>{getPickingLabel(pk)}</strong>
                          {late ? <span className="wo-late-flag">Late</span> : null}
                          {bo ? <span className="wo-bo-flag">Backorder</span> : null}
                        </td>
                        <td>{op ? String(op.name ?? op.code ?? op.id) : "—"}</td>
                        <td>{wh ? String(wh.name ?? wh.code ?? wh.id) : "—"}</td>
                        <td>{normalizeDateKey(pk.scheduled_date) || "—"}</td>
                        <td>{pk.origin ? String(pk.origin) : "—"}</td>
                        <td>
                          <span className={statusClass(pk.status)}>{pk.status ?? "draft"}</span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </Fragment>
  );
}

const root = document.getElementById("warehouse-overview-root");
if (root) {
  mount(WarehouseOverviewApp, root);
}
`.trim();
