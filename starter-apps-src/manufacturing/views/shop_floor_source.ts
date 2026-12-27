export const shopFloorCss = `
* { box-sizing: border-box; }
.sf-app {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  min-height: 100vh;
  padding: 1rem;
  background: var(--sm-bg, #f8fafc);
  color: var(--sm-fg, #0f172a);
  font-family: system-ui, -apple-system, sans-serif;
}
.sf-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding-block: 0.75rem;
  padding-inline: 1rem;
  background: var(--sm-card, #ffffff);
  border: 1px solid var(--sm-border, #e2e8f0);
  border-radius: 0.875rem;
}
.sf-title-group {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
}
.sf-title {
  margin: 0;
  font-size: 1.25rem;
  font-weight: 700;
  text-align: start;
}
.sf-subtitle {
  margin: 0;
  font-size: 0.85rem;
  color: #64748b;
  text-align: start;
}
.sf-header-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}
.sf-btn {
  min-height: 44px;
  padding-block: 0.5rem;
  padding-inline: 1rem;
  border: 1px solid var(--sm-border, #cbd5e1);
  border-radius: 0.65rem;
  background: var(--sm-card, #ffffff);
  color: inherit;
  font-size: 0.9rem;
  font-weight: 600;
  cursor: pointer;
}
.sf-btn:hover {
  border-color: var(--sm-primary, #0f766e);
}
.sf-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.sf-btn-primary {
  min-height: 46px;
  padding-block: 0.55rem;
  padding-inline: 1.25rem;
  border: none;
  border-radius: 0.65rem;
  background: var(--sm-primary, #0f766e);
  color: #ffffff;
  font-size: 0.95rem;
  font-weight: 700;
  cursor: pointer;
}
.sf-btn-primary:hover {
  opacity: 0.92;
}
.sf-btn-primary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.sf-btn-start {
  min-height: 46px;
  padding-block: 0.55rem;
  padding-inline: 1.25rem;
  border: none;
  border-radius: 0.65rem;
  background: #2563eb;
  color: #ffffff;
  font-size: 0.95rem;
  font-weight: 700;
  cursor: pointer;
}
.sf-btn-start:hover {
  background: #1d4ed8;
}
.sf-btn-start:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.sf-btn-complete {
  min-height: 46px;
  padding-block: 0.55rem;
  padding-inline: 1.25rem;
  border: none;
  border-radius: 0.65rem;
  background: #059669;
  color: #ffffff;
  font-size: 0.95rem;
  font-weight: 700;
  cursor: pointer;
}
.sf-btn-complete:hover {
  background: #047857;
}
.sf-btn-complete:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.sf-btn-close-mo {
  min-height: 46px;
  padding-block: 0.55rem;
  padding-inline: 1.25rem;
  border: none;
  border-radius: 0.65rem;
  background: #7c3aed;
  color: #ffffff;
  font-size: 0.95rem;
  font-weight: 700;
  cursor: pointer;
}
.sf-btn-close-mo:hover {
  background: #6d28d9;
}
.sf-btn-close-mo:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.sf-kpis {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 0.75rem;
}
.sf-kpi-card {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  padding-block: 0.85rem;
  padding-inline: 1rem;
  background: var(--sm-card, #ffffff);
  border: 1px solid var(--sm-border, #e2e8f0);
  border-inline-start-width: 4px;
  border-radius: 0.75rem;
  text-align: start;
}
.sf-kpi-ready { border-inline-start-color: #2563eb; }
.sf-kpi-progress { border-inline-start-color: #d97706; }
.sf-kpi-done { border-inline-start-color: #059669; }
.sf-kpi-to-close { border-inline-start-color: #7c3aed; }
.sf-kpi-label {
  font-size: 0.8rem;
  font-weight: 600;
  color: #64748b;
  text-transform: uppercase;
  letter-spacing: 0.03em;
}
.sf-kpi-value {
  font-size: 1.75rem;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  line-height: 1.1;
}
.sf-pills-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  padding-block: 0.65rem;
  padding-inline: 0.85rem;
  background: var(--sm-card, #ffffff);
  border: 1px solid var(--sm-border, #e2e8f0);
  border-radius: 0.75rem;
}
.sf-pill {
  min-height: 44px;
  padding-block: 0.45rem;
  padding-inline: 1rem;
  border: 1px solid var(--sm-border, #cbd5e1);
  border-radius: 9999px;
  background: var(--sm-bg, #f8fafc);
  color: inherit;
  font-size: 0.88rem;
  font-weight: 600;
  cursor: pointer;
}
.sf-pill:hover {
  border-color: var(--sm-primary, #0f766e);
}
.sf-pill.active {
  background: var(--sm-primary, #0f766e);
  border-color: var(--sm-primary, #0f766e);
  color: #ffffff;
}
.sf-error {
  padding-block: 0.7rem;
  padding-inline: 0.95rem;
  border-radius: 0.65rem;
  border: 1px solid #fecaca;
  background: #fef2f2;
  color: #991b1b;
  font-size: 0.9rem;
  font-weight: 500;
  text-align: start;
}
.sf-section {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
.sf-section-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}
.sf-section-title {
  margin: 0;
  font-size: 1.05rem;
  font-weight: 700;
  text-align: start;
}
.sf-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(330px, 1fr));
  gap: 0.9rem;
}
.sf-card {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  padding: 1rem;
  background: var(--sm-card, #ffffff);
  border: 1px solid var(--sm-border, #e2e8f0);
  border-radius: 0.875rem;
  text-align: start;
}
.sf-card-progress {
  border-color: #f59e0b;
  box-shadow: 0 0 0 2px rgba(245, 158, 11, 0.18);
}
.sf-card-ready {
  border-color: #93c5fd;
}
.sf-card-done {
  opacity: 0.86;
}
.sf-card-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.6rem;
}
.sf-card-title {
  margin: 0;
  font-size: 1.02rem;
  font-weight: 700;
}
.sf-card-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem 0.75rem;
  font-size: 0.82rem;
  color: #475569;
}
.sf-badge {
  display: inline-flex;
  align-items: center;
  padding-block: 0.25rem;
  padding-inline: 0.65rem;
  border-radius: 9999px;
  font-size: 0.75rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  white-space: nowrap;
}
.sf-badge-pending { background: #f1f5f9; color: #475569; }
.sf-badge-ready { background: #dbeafe; color: #1d4ed8; }
.sf-badge-progress { background: #fef3c7; color: #b45309; }
.sf-badge-done { background: #d1fae5; color: #047857; }
.sf-badge-to_close { background: #ede9fe; color: #6d28d9; }
.sf-badge-cancel { background: #fee2e2; color: #b91c1c; }
.sf-timer-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding-block: 0.55rem;
  padding-inline: 0.75rem;
  border-radius: 0.65rem;
  background: var(--sm-bg, #f8fafc);
  border: 1px solid var(--sm-border, #e2e8f0);
}
.sf-timer-active {
  background: #fffbeb;
  border-color: #fcd34d;
}
.sf-timer-label {
  font-size: 0.8rem;
  font-weight: 600;
  color: #64748b;
}
.sf-timer-value {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 1.15rem;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
.sf-instructions-toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  min-height: 44px;
  padding-block: 0.45rem;
  padding-inline: 0.75rem;
  border: 1px solid var(--sm-border, #cbd5e1);
  border-radius: 0.6rem;
  background: var(--sm-bg, #f8fafc);
  color: inherit;
  font-size: 0.85rem;
  font-weight: 600;
  cursor: pointer;
  text-align: start;
}
.sf-instructions-body {
  padding-block: 0.65rem;
  padding-inline: 0.8rem;
  border-radius: 0.6rem;
  background: #f1f5f9;
  color: #1e293b;
  font-size: 0.86rem;
  line-height: 1.45;
  white-space: pre-wrap;
  text-align: start;
}
.sf-field-group {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
}
.sf-field-label {
  font-size: 0.78rem;
  font-weight: 600;
  color: #475569;
  text-align: start;
}
.sf-input {
  width: 100%;
  min-height: 44px;
  padding-block: 0.5rem;
  padding-inline: 0.75rem;
  border: 1px solid var(--sm-border, #cbd5e1);
  border-radius: 0.6rem;
  background: var(--sm-bg, #ffffff);
  color: inherit;
  font-size: 0.92rem;
}
.sf-qc-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.5rem;
}
.sf-qc-btn {
  min-height: 44px;
  padding-block: 0.45rem;
  padding-inline: 0.75rem;
  border: 1px solid var(--sm-border, #cbd5e1);
  border-radius: 0.6rem;
  background: var(--sm-bg, #f8fafc);
  color: inherit;
  font-size: 0.88rem;
  font-weight: 700;
  cursor: pointer;
}
.sf-qc-btn.pass-active {
  background: #d1fae5;
  border-color: #059669;
  color: #065f46;
}
.sf-qc-btn.fail-active {
  background: #fee2e2;
  border-color: #dc2626;
  color: #991b1b;
}
.sf-card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-block-start: auto;
}
.sf-card-actions > button {
  flex: 1;
  min-width: 130px;
}
.sf-mo-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 0.75rem;
}
.sf-mo-card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.9rem 1rem;
  background: var(--sm-card, #ffffff);
  border: 1px solid #c4b5fd;
  border-inline-start-width: 4px;
  border-inline-start-color: #7c3aed;
  border-radius: 0.8rem;
}
.sf-mo-info {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  text-align: start;
}
.sf-empty {
  padding: 1.5rem;
  text-align: center;
  color: #64748b;
  background: var(--sm-card, #ffffff);
  border: 1px dashed var(--sm-border, #cbd5e1);
  border-radius: 0.75rem;
  font-size: 0.92rem;
}
.sf-muted-note {
  font-size: 0.82rem;
  color: #64748b;
  margin-inline-start: 0.35rem;
}
`.trim();

export const shopFloorHtml = `<div id="shop-floor-root"></div>`;

export const shopFloorTsx = `
const { h, Fragment, mount, useState, useEffect, useMemo } = sm.ui;

type QualityChoice = "pass" | "fail";

interface RelationValue {
  id?: string;
  name?: string;
  code?: string;
  mo_number?: string;
  reference?: string;
}

interface WorkcenterRow {
  id: string;
  name?: string;
  code?: string;
  status?: string;
  capacity?: number | string | null;
}

interface ProductionRow {
  id: string;
  name?: string;
  mo_number?: string;
  reference?: string;
  status?: string;
  product_id?: string | RelationValue | null;
  qty_producing?: number | string | null;
  qty_produced?: number | string | null;
  product_qty?: number | string | null;
  qty_to_produce?: number | string | null;
}

interface WorkorderRow {
  id: string;
  name?: string;
  sequence?: number | string | null;
  status?: string;
  production_id?: string | RelationValue | null;
  workcenter_id?: string | RelationValue | null;
  work_center_id?: string | RelationValue | null;
  duration_expected?: number | string | null;
  planned_duration?: number | string | null;
  duration_real?: number | string | null;
  real_duration?: number | string | null;
  date_start?: string | null;
  started_at?: string | null;
  updated_at?: string | null;
  work_instructions?: string | null;
  instructions?: string | null;
  quality_state?: string | null;
  quality_check?: string | null;
  operator_name?: string | null;
  operator?: string | null;
}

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

function extractRelationLabel(
  value: string | RelationValue | null | undefined,
  fallback: string,
): string {
  if (!value) return fallback;
  if (typeof value === "object") {
    const label = value.name || value.mo_number || value.reference || value.code;
    if (typeof label === "string" && label.trim().length > 0) return label.trim();
  }
  return fallback;
}

function toNumber(value: number | string | null | undefined): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function formatDurationSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const hh = hours < 10 ? "0" + String(hours) : String(hours);
  const mm = minutes < 10 ? "0" + String(minutes) : String(minutes);
  const ss = seconds < 10 ? "0" + String(seconds) : String(seconds);
  return hh + ":" + mm + ":" + ss;
}

function getWorkorderStatusLabel(status: string): string {
  if (status === "pending") return "Pending";
  if (status === "ready") return "Ready";
  if (status === "progress") return "In Progress";
  if (status === "done") return "Done";
  if (status === "cancel" || status === "cancelled") return "Cancelled";
  return status || "Unknown";
}

function getWorkorderBadgeClass(status: string): string {
  if (status === "pending") return "sf-badge sf-badge-pending";
  if (status === "ready") return "sf-badge sf-badge-ready";
  if (status === "progress") return "sf-badge sf-badge-progress";
  if (status === "done") return "sf-badge sf-badge-done";
  if (status === "cancel" || status === "cancelled") return "sf-badge sf-badge-cancel";
  return "sf-badge sf-badge-pending";
}

function getMoLabel(mo: ProductionRow): string {
  const label = mo.mo_number || mo.name || mo.reference;
  return typeof label === "string" && label.trim().length > 0 ? label.trim() : mo.id;
}

function getWoWorkcenterId(wo: WorkorderRow): string | null {
  return extractRelationId(wo.workcenter_id ?? wo.work_center_id);
}

function getWoInstructions(wo: WorkorderRow): string {
  const raw = wo.work_instructions ?? wo.instructions ?? "";
  return typeof raw === "string" ? raw.trim() : "";
}

function getWoPlannedMinutes(wo: WorkorderRow): number {
  return toNumber(wo.duration_expected ?? wo.planned_duration);
}

function getWoRealMinutes(wo: WorkorderRow): number {
  return toNumber(wo.duration_real ?? wo.real_duration);
}

function parseStartTimestampMs(wo: WorkorderRow, clientStarts: Record<string, number>): number | null {
  const clientStart = clientStarts[wo.id];
  if (typeof clientStart === "number" && Number.isFinite(clientStart)) return clientStart;
  const rawDate = wo.date_start ?? wo.started_at ?? wo.updated_at ?? null;
  if (typeof rawDate === "string" && rawDate.trim().length > 0) {
    const parsed = Date.parse(rawDate);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function ShopFloorApp() {
  const [workcenters, setWorkcenters] = useState<WorkcenterRow[]>([]);
  const [workorders, setWorkorders] = useState<WorkorderRow[]>([]);
  const [productions, setProductions] = useState<ProductionRow[]>([]);
  const [selectedWcId, setSelectedWcId] = useState<string>("all");
  const [showDone, setShowDone] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [expandedByWo, setExpandedByWo] = useState<Record<string, boolean>>({});
  const [operatorByWo, setOperatorByWo] = useState<Record<string, string>>({});
  const [qualityByWo, setQualityByWo] = useState<Record<string, QualityChoice>>({});
  const [clientStarts, setClientStarts] = useState<Record<string, number>>({});

  async function loadAll() {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [wcRes, woRes, moRes] = await Promise.all([
        sm.data.list("mrp_workcenter", { limit: 100 }),
        sm.data.list("mrp_workorder", { limit: 200, sort: "sequence" }),
        sm.data.list("mrp_production", { limit: 200 }),
      ]);
      const wcRows = Array.isArray(wcRes?.data) ? (wcRes.data as WorkcenterRow[]) : [];
      const woRows = Array.isArray(woRes?.data) ? (woRes.data as WorkorderRow[]) : [];
      const moRows = Array.isArray(moRes?.data) ? (moRes.data as ProductionRow[]) : [];
      setWorkcenters(wcRows);
      setWorkorders(woRows);
      setProductions(moRows);
      setOperatorByWo((prev) => {
        const next: Record<string, string> = { ...prev };
        for (const wo of woRows) {
          if (typeof next[wo.id] !== "string") {
            const existingOp = wo.operator_name ?? wo.operator ?? "";
            if (typeof existingOp === "string" && existingOp.trim().length > 0) {
              next[wo.id] = existingOp.trim();
            }
          }
        }
        return next;
      });
      setQualityByWo((prev) => {
        const next: Record<string, QualityChoice> = { ...prev };
        for (const wo of woRows) {
          if (!next[wo.id]) {
            const q = (wo.quality_state ?? wo.quality_check ?? "").toLowerCase();
            next[wo.id] = q === "fail" ? "fail" : "pass";
          }
        }
        return next;
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to load shop floor data";
      setErrorMsg(msg);
      void sm.ui.toast(msg, "error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  useEffect(() => {
    const hasInProgress = workorders.some((wo) => wo.status === "progress");
    if (!hasInProgress) return undefined;
    const intervalId = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => {
      window.clearInterval(intervalId);
    };
  }, [workorders]);

  const workcenterMap = useMemo(() => {
    const map: Record<string, WorkcenterRow> = {};
    for (const wc of workcenters) map[wc.id] = wc;
    return map;
  }, [workcenters]);

  const productionMap = useMemo(() => {
    const map: Record<string, ProductionRow> = {};
    for (const mo of productions) map[mo.id] = mo;
    return map;
  }, [productions]);

  const toCloseMos = useMemo(
    () => productions.filter((mo) => mo.status === "to_close"),
    [productions],
  );

  const kpis = useMemo(() => {
    let ready = 0;
    let progress = 0;
    let done = 0;
    for (const wo of workorders) {
      if (wo.status === "ready") ready += 1;
      else if (wo.status === "progress") progress += 1;
      else if (wo.status === "done") done += 1;
    }
    return {
      ready,
      progress,
      done,
      toClose: toCloseMos.length,
    };
  }, [workorders, toCloseMos]);

  const filteredWorkorders = useMemo(() => {
    return workorders.filter((wo) => {
      if (selectedWcId !== "all") {
        const wcId = getWoWorkcenterId(wo);
        if (wcId !== selectedWcId) return false;
      }
      if (!showDone && wo.status === "done") return false;
      if (wo.status === "cancel" || wo.status === "cancelled") return false;
      return true;
    });
  }, [workorders, selectedWcId, showDone]);

  function toggleInstructions(woId: string) {
    setExpandedByWo((prev) => ({ ...prev, [woId]: !prev[woId] }));
  }

  function handleOperatorChange(woId: string, value: string) {
    setOperatorByWo((prev) => ({ ...prev, [woId]: value }));
  }

  function handleQualityChange(woId: string, choice: QualityChoice) {
    setQualityByWo((prev) => ({ ...prev, [woId]: choice }));
  }

  async function handleStartWorkorder(wo: WorkorderRow) {
    if (busyId) return;
    setBusyId(wo.id);
    setErrorMsg(null);
    const operatorName = (operatorByWo[wo.id] ?? "").trim();
    try {
      await sm.actions.run("mrp_workorder", "start_workorder", {
        id: wo.id,
        input: operatorName.length > 0 ? { operatorName } : {},
      });
      setClientStarts((prev) => ({ ...prev, [wo.id]: Date.now() }));
      setNowMs(Date.now());
      void sm.ui.toast("Work order started", "success");
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to start work order";
      setErrorMsg(msg);
      void sm.ui.toast(msg, "error");
    } finally {
      setBusyId(null);
    }
  }

  async function handleCompleteWorkorder(wo: WorkorderRow) {
    if (busyId) return;
    setBusyId(wo.id);
    setErrorMsg(null);
    const operatorName = (operatorByWo[wo.id] ?? "").trim();
    const qualityChoice: QualityChoice = qualityByWo[wo.id] ?? "pass";
    const startMs = parseStartTimestampMs(wo, clientStarts);
    const elapsedSeconds = startMs !== null ? Math.max(0, Math.floor((Date.now() - startMs) / 1000)) : 0;
    const elapsedMinutes = Math.max(1, Math.round(elapsedSeconds / 60));
    const inputPayload: Record<string, string | number> = {
      durationReal: elapsedMinutes,
      qualityState: qualityChoice,
    };
    if (operatorName.length > 0) {
      inputPayload.operatorName = operatorName;
    }
    try {
      await sm.actions.run("mrp_workorder", "complete_workorder", {
        id: wo.id,
        input: inputPayload,
      });
      void sm.ui.toast("Work order completed (" + qualityChoice.toUpperCase() + ")", "success");
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to complete work order";
      setErrorMsg(msg);
      void sm.ui.toast(msg, "error");
    } finally {
      setBusyId(null);
    }
  }

  async function handleCloseProduction(mo: ProductionRow) {
    if (busyId) return;
    setBusyId(mo.id);
    setErrorMsg(null);
    try {
      await sm.actions.run("mrp_production", "complete_production", {
        id: mo.id,
        input: {},
      });
      void sm.ui.toast("Closed " + getMoLabel(mo), "success");
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to close manufacturing order";
      setErrorMsg(msg);
      void sm.ui.toast(msg, "error");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Fragment>
      <div className="sf-app">
        <header className="sf-header">
          <div className="sf-title-group">
            <h1 className="sf-title">Shop Floor</h1>
            <p className="sf-subtitle">
              Work order execution, live timer, quality checks, and MO closeout
            </p>
          </div>
          <div className="sf-header-actions">
            <button
              type="button"
              className="sf-btn"
              onClick={() => setShowDone((prev) => !prev)}
            >
              {showDone ? "Hide Done" : "Show Done (" + String(kpis.done) + ")"}
            </button>
            <button
              type="button"
              className="sf-btn-primary"
              disabled={loading || busyId !== null}
              onClick={() => {
                void loadAll();
              }}
            >
              {loading ? "Refreshing..." : "Refresh"}
            </button>
          </div>
        </header>

        {errorMsg ? <div className="sf-error">{errorMsg}</div> : null}

        <section className="sf-kpis" aria-label="Shop Floor Summary">
          <div className="sf-kpi-card sf-kpi-ready">
            <span className="sf-kpi-label">Ready</span>
            <span className="sf-kpi-value">{kpis.ready}</span>
          </div>
          <div className="sf-kpi-card sf-kpi-progress">
            <span className="sf-kpi-label">In Progress</span>
            <span className="sf-kpi-value">{kpis.progress}</span>
          </div>
          <div className="sf-kpi-card sf-kpi-done">
            <span className="sf-kpi-label">Done</span>
            <span className="sf-kpi-value">{kpis.done}</span>
          </div>
          <div className="sf-kpi-card sf-kpi-to-close">
            <span className="sf-kpi-label">To Close</span>
            <span className="sf-kpi-value">{kpis.toClose}</span>
          </div>
        </section>

        <nav className="sf-pills-bar" aria-label="Work Center Filter">
          <button
            type="button"
            className={"sf-pill" + (selectedWcId === "all" ? " active" : "")}
            onClick={() => setSelectedWcId("all")}
          >
            All Work Centers
          </button>
          {workcenters.map((wc) => (
            <button
              key={wc.id}
              type="button"
              className={"sf-pill" + (selectedWcId === wc.id ? " active" : "")}
              onClick={() => setSelectedWcId(wc.id)}
            >
              {wc.name || wc.code || wc.id}
            </button>
          ))}
        </nav>

        {toCloseMos.length > 0 ? (
          <section className="sf-section">
            <div className="sf-section-header">
              <h2 className="sf-section-title">
                Manufacturing Orders Ready to Close ({toCloseMos.length})
              </h2>
            </div>
            <div className="sf-mo-list">
              {toCloseMos.map((mo) => {
                const qty = toNumber(
                  mo.qty_producing ?? mo.qty_produced ?? mo.product_qty ?? mo.qty_to_produce,
                );
                const prodLabel = extractRelationLabel(mo.product_id, "Product");
                return (
                  <div key={mo.id} className="sf-mo-card">
                    <div className="sf-mo-info">
                      <strong>{getMoLabel(mo)}</strong>
                      <span className="sf-card-meta">
                        <span>{prodLabel}</span>
                        {qty > 0 ? <span>{"Qty: " + String(qty)}</span> : null}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="sf-btn-close-mo"
                      disabled={busyId !== null}
                      onClick={() => {
                        void handleCloseProduction(mo);
                      }}
                    >
                      {busyId === mo.id ? "Closing..." : "Close MO"}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}

        <section className="sf-section">
          <div className="sf-section-header">
            <h2 className="sf-section-title">
              Work Orders ({filteredWorkorders.length})
            </h2>
          </div>

          {loading && workorders.length === 0 ? (
            <div className="sf-empty">Loading work orders...</div>
          ) : filteredWorkorders.length === 0 ? (
            <div className="sf-empty">
              No work orders match the selected work center and status filter.
            </div>
          ) : (
            <div className="sf-grid">
              {filteredWorkorders.map((wo) => {
                const status = wo.status ?? "pending";
                const wcId = getWoWorkcenterId(wo);
                const wc = wcId ? workcenterMap[wcId] : undefined;
                const wcLabel = wc?.name || wc?.code || extractRelationLabel(wo.workcenter_id ?? wo.work_center_id, "Unassigned");
                const moId = extractRelationId(wo.production_id);
                const mo = moId ? productionMap[moId] : undefined;
                const moLabel = mo ? getMoLabel(mo) : extractRelationLabel(wo.production_id, "—");
                const plannedMin = getWoPlannedMinutes(wo);
                const realMin = getWoRealMinutes(wo);
                const instructions = getWoInstructions(wo);
                const isExpanded = Boolean(expandedByWo[wo.id]);
                const operatorVal = operatorByWo[wo.id] ?? "";
                const qcChoice: QualityChoice = qualityByWo[wo.id] ?? "pass";
                const isProgress = status === "progress";
                const isReady = status === "ready";
                const isDone = status === "done";
                const startMs = isProgress ? parseStartTimestampMs(wo, clientStarts) : null;
                const elapsedSec = startMs !== null ? Math.max(0, Math.floor((nowMs - startMs) / 1000)) : 0;
                const cardClass =
                  "sf-card" +
                  (isProgress ? " sf-card-progress" : isReady ? " sf-card-ready" : isDone ? " sf-card-done" : "");

                return (
                  <article key={wo.id} className={cardClass}>
                    <div className="sf-card-top">
                      <div>
                        <h3 className="sf-card-title">{wo.name || "Operation " + String(wo.sequence ?? "")}</h3>
                        <div className="sf-card-meta">
                          <span>{"MO: " + moLabel}</span>
                          <span>{"WC: " + wcLabel}</span>
                          {wo.sequence !== undefined && wo.sequence !== null ? (
                            <span>{"#" + String(wo.sequence)}</span>
                          ) : null}
                        </div>
                      </div>
                      <span className={getWorkorderBadgeClass(status)}>
                        {getWorkorderStatusLabel(status)}
                      </span>
                    </div>

                    <div className={"sf-timer-row" + (isProgress ? " sf-timer-active" : "")}>
                      <span className="sf-timer-label">
                        {isProgress
                          ? "Elapsed"
                          : isDone
                            ? "Actual Duration"
                            : "Planned Duration"}
                      </span>
                      <span className="sf-timer-value">
                        {isProgress
                          ? formatDurationSeconds(elapsedSec)
                          : isDone
                            ? String(realMin) + " min"
                            : String(plannedMin) + " min"}
                      </span>
                    </div>

                    {instructions.length > 0 ? (
                      <div>
                        <button
                          type="button"
                          className="sf-instructions-toggle"
                          onClick={() => toggleInstructions(wo.id)}
                        >
                          <span>Work Instructions</span>
                          <span>{isExpanded ? "Hide" : "Show"}</span>
                        </button>
                        {isExpanded ? (
                          <div className="sf-instructions-body">{instructions}</div>
                        ) : null}
                      </div>
                    ) : null}

                    {!isDone ? (
                      <Fragment>
                        <div className="sf-field-group">
                          <label className="sf-field-label" htmlFor={"sf-op-" + wo.id}>
                            Operator Name
                          </label>
                          <input
                            id={"sf-op-" + wo.id}
                            type="text"
                            className="sf-input"
                            placeholder="Enter operator name"
                            value={operatorVal}
                            disabled={busyId !== null}
                            onInput={(e) => {
                              const target = e.target as HTMLInputElement;
                              handleOperatorChange(wo.id, target.value);
                            }}
                          />
                        </div>

                        <div className="sf-field-group">
                          <span className="sf-field-label">Quality Check</span>
                          <div className="sf-qc-row">
                            <button
                              type="button"
                              className={"sf-qc-btn" + (qcChoice === "pass" ? " pass-active" : "")}
                              disabled={busyId !== null}
                              onClick={() => handleQualityChange(wo.id, "pass")}
                            >
                              Pass
                            </button>
                            <button
                              type="button"
                              className={"sf-qc-btn" + (qcChoice === "fail" ? " fail-active" : "")}
                              disabled={busyId !== null}
                              onClick={() => handleQualityChange(wo.id, "fail")}
                            >
                              Fail
                            </button>
                          </div>
                        </div>
                      </Fragment>
                    ) : (
                      <div className="sf-card-meta">
                        <span>{"Operator: " + (operatorVal || "—")}</span>
                        <span>{"QC: " + (wo.quality_state ?? wo.quality_check ?? "—")}</span>
                      </div>
                    )}

                    <div className="sf-card-actions">
                      {isReady ? (
                        <button
                          type="button"
                          className="sf-btn-start"
                          disabled={busyId !== null}
                          onClick={() => {
                            void handleStartWorkorder(wo);
                          }}
                        >
                          {busyId === wo.id ? "Starting..." : "Start"}
                        </button>
                      ) : null}
                      {isProgress ? (
                        <button
                          type="button"
                          className="sf-btn-complete"
                          disabled={busyId !== null}
                          onClick={() => {
                            void handleCompleteWorkorder(wo);
                          }}
                        >
                          {busyId === wo.id ? "Completing..." : "Complete"}
                        </button>
                      ) : null}
                      {status === "pending" ? (
                        <span className="sf-muted-note">Waiting for previous operation</span>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </Fragment>
  );
}

const root = document.getElementById("shop-floor-root");
if (root) {
  mount(ShopFloorApp, root);
}
`.trim();
