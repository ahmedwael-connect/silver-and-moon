export const barcodeScannerCss = `
* { box-sizing: border-box; }
.bc-app {
  display: flex;
  flex-direction: column;
  gap: 0.875rem;
  min-height: 100vh;
  padding: 0.875rem;
  background: var(--sm-bg, #f8fafc);
  color: var(--sm-fg, #0f172a);
  font-family: system-ui, -apple-system, sans-serif;
}
.bc-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.625rem;
  padding: 0.75rem 1rem;
  background: var(--sm-card, #ffffff);
  border: 1px solid var(--sm-border, #e2e8f0);
  border-radius: 0.75rem;
}
.bc-title-group {
  display: flex;
  align-items: center;
  gap: 0.625rem;
}
.bc-title {
  margin: 0;
  font-size: 1.15rem;
  font-weight: 700;
}
.bc-tabs {
  display: flex;
  gap: 0.4rem;
}
.bc-tab {
  min-height: 42px;
  padding: 0.5rem 1rem;
  border-radius: 0.6rem;
  border: 1px solid var(--sm-border, #cbd5e1);
  background: var(--sm-bg, #f8fafc);
  color: inherit;
  font-size: 0.88rem;
  font-weight: 600;
  cursor: pointer;
}
.bc-tab.active {
  background: var(--sm-primary, #10b981);
  border-color: var(--sm-primary, #10b981);
  color: #ffffff;
}
.bc-scan-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  padding: 0.875rem 1rem;
  background: var(--sm-card, #ffffff);
  border: 2px solid var(--sm-primary, #10b981);
  border-radius: 0.75rem;
  align-items: center;
}
.bc-scan-input {
  flex: 1;
  min-width: 220px;
  min-height: 46px;
  padding: 0.6rem 0.875rem;
  border: 1px solid var(--sm-border, #cbd5e1);
  border-radius: 0.6rem;
  font-size: 1rem;
  background: var(--sm-bg, #ffffff);
  color: inherit;
}
.bc-btn {
  min-height: 44px;
  padding: 0.5rem 0.95rem;
  border: 1px solid var(--sm-border, #cbd5e1);
  border-radius: 0.6rem;
  background: var(--sm-card, #ffffff);
  color: inherit;
  font-size: 0.88rem;
  font-weight: 600;
  cursor: pointer;
}
.bc-btn:hover {
  border-color: var(--sm-primary, #10b981);
}
.bc-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.bc-btn-primary {
  min-height: 44px;
  padding: 0.5rem 1.1rem;
  border: none;
  border-radius: 0.6rem;
  background: var(--sm-primary, #10b981);
  color: #ffffff;
  font-size: 0.9rem;
  font-weight: 700;
  cursor: pointer;
}
.bc-btn-primary:hover {
  opacity: 0.92;
}
.bc-btn-primary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.bc-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.bc-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.3rem 0.7rem;
  border-radius: 9999px;
  font-size: 0.78rem;
  font-weight: 600;
  background: var(--sm-card, #ffffff);
  border: 1px solid var(--sm-border, #cbd5e1);
}
.bc-chip-loc {
  border-color: rgba(14, 165, 233, 0.4);
  background: rgba(14, 165, 233, 0.1);
  color: #0369a1;
}
.bc-chip-lot {
  border-color: rgba(139, 92, 246, 0.4);
  background: rgba(139, 92, 246, 0.1);
  color: #6d28d9;
}
.bc-chip-clear {
  border: none;
  background: transparent;
  color: inherit;
  font-weight: 700;
  cursor: pointer;
  padding: 0;
  margin-inline-start: 0.2rem;
}
.bc-error {
  padding: 0.65rem 0.875rem;
  border-radius: 0.6rem;
  border: 1px solid #fecaca;
  background: #fef2f2;
  color: #991b1b;
  font-size: 0.85rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}
.bc-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 300px;
  gap: 0.875rem;
  align-items: start;
}
@media (max-width: 900px) {
  .bc-grid {
    grid-template-columns: 1fr;
  }
}
.bc-panel {
  background: var(--sm-card, #ffffff);
  border: 1px solid var(--sm-border, #e2e8f0);
  border-radius: 0.75rem;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
.bc-panel-header {
  padding: 0.75rem 1rem;
  border-bottom: 1px solid var(--sm-border, #e2e8f0);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  font-weight: 700;
  font-size: 0.92rem;
}
.bc-panel-body {
  padding: 0.9rem 1rem;
  display: flex;
  flex-direction: column;
  gap: 0.8rem;
}
.bc-field {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
}
.bc-field label {
  font-size: 0.76rem;
  font-weight: 600;
  color: var(--sm-muted-fg, #475569);
  text-transform: uppercase;
  letter-spacing: 0.03em;
}
.bc-select,
.bc-input {
  width: 100%;
  min-height: 44px;
  padding: 0.5rem 0.75rem;
  border: 1px solid var(--sm-border, #cbd5e1);
  border-radius: 0.55rem;
  background: var(--sm-bg, #ffffff);
  color: inherit;
  font-size: 0.9rem;
}
.bc-form-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
  gap: 0.75rem;
}
.bc-moves-list {
  display: flex;
  flex-direction: column;
  gap: 0.625rem;
}
.bc-move-card {
  border: 1px solid var(--sm-border, #e2e8f0);
  border-inline-start: 4px solid var(--sm-border, #cbd5e1);
  border-radius: 0.65rem;
  padding: 0.75rem 0.875rem;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  background: var(--sm-bg, #f8fafc);
}
.bc-move-card.is-complete {
  border-inline-start-color: #10b981;
  background: rgba(16, 185, 129, 0.07);
}
.bc-move-card.is-dirty {
  border-color: #0284c7;
}
.bc-move-info {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  min-width: 180px;
}
.bc-move-title {
  font-weight: 700;
  font-size: 0.95rem;
}
.bc-move-sub {
  font-size: 0.78rem;
  color: var(--sm-muted-fg, #64748b);
}
.bc-stepper {
  display: flex;
  align-items: center;
  gap: 0.4rem;
}
.bc-step-btn {
  width: 44px;
  height: 44px;
  border: 1px solid var(--sm-border, #cbd5e1);
  border-radius: 0.55rem;
  background: var(--sm-card, #ffffff);
  color: inherit;
  font-size: 1.25rem;
  font-weight: 700;
  cursor: pointer;
}
.bc-qty-input {
  width: 82px;
  height: 44px;
  text-align: center;
  border: 1px solid var(--sm-border, #cbd5e1);
  border-radius: 0.55rem;
  background: var(--sm-card, #ffffff);
  color: inherit;
  font-size: 1rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.bc-demand-label {
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--sm-muted-fg, #475569);
  margin-inline-start: 0.25rem;
  white-space: nowrap;
}
.bc-actions-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.625rem;
  padding-block-start: 0.5rem;
  border-top: 1px solid var(--sm-border, #e2e8f0);
}
.bc-quant-banner {
  padding: 0.75rem 0.9rem;
  border-radius: 0.6rem;
  background: rgba(16, 185, 129, 0.1);
  border: 1px solid rgba(16, 185, 129, 0.3);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}
.bc-quant-val {
  font-size: 1.25rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: #047857;
}
.bc-log-list {
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
  max-height: 55vh;
  overflow-y: auto;
}
.bc-log-item {
  padding: 0.5rem 0.65rem;
  border-radius: 0.5rem;
  border: 1px solid var(--sm-border, #e2e8f0);
  background: var(--sm-bg, #f8fafc);
  font-size: 0.8rem;
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
}
.bc-log-ok { border-inline-start: 3px solid #10b981; }
.bc-log-warn { border-inline-start: 3px solid #f59e0b; }
.bc-log-time {
  font-size: 0.7rem;
  color: var(--sm-muted-fg, #64748b);
}
.bc-empty {
  text-align: center;
  padding: 1.5rem 1rem;
  color: var(--sm-muted-fg, #64748b);
  font-size: 0.88rem;
}
`.trim();

export const barcodeScannerHtml = `<div id="barcode-scanner-root"></div>`;

export const barcodeScannerTsx = `
type ScannerMode = "transfer" | "cycle_count";

interface RelationValue {
  id?: string;
  name?: string;
  code?: string;
  complete_name?: string;
}

interface PickingRow {
  id: string;
  name?: string;
  reference?: string;
  picking_number?: string;
  status?: string;
  origin?: string;
  backorder_policy?: string;
  src_location_id?: string | RelationValue | null;
  dst_location_id?: string | RelationValue | null;
}

interface StockMoveRow {
  id: string;
  picking_id?: string | RelationValue | null;
  product_id?: string | RelationValue | null;
  catalog_product_id?: string | RelationValue | null;
  variant_id?: string | RelationValue | null;
  lot_id?: string | RelationValue | null;
  src_location_id?: string | RelationValue | null;
  dst_location_id?: string | RelationValue | null;
  qty_demand?: number | string | null;
  qty_done?: number | string | null;
  quantity?: number | string | null;
  status?: string;
}

interface LocationRow {
  id: string;
  name?: string;
  complete_name?: string;
  code?: string;
  barcode?: string;
  location_type?: string;
}

interface ProductRow {
  id: string;
  name?: string;
  sku?: string;
  default_code?: string;
  barcode?: string;
}

interface LotRow {
  id: string;
  name?: string;
  barcode?: string;
  product_id?: string | RelationValue | null;
}

interface QuantRow {
  id: string;
  product_id?: string | RelationValue | null;
  catalog_product_id?: string | RelationValue | null;
  location_id?: string | RelationValue | null;
  lot_id?: string | RelationValue | null;
  quantity?: number | string | null;
  on_hand_qty?: number | string | null;
}

interface AdjustmentRow {
  id: string;
  name?: string;
  reference?: string;
  status?: string;
  product_id?: string | RelationValue | null;
  catalog_product_id?: string | RelationValue | null;
  location_id?: string | RelationValue | null;
  lot_id?: string | RelationValue | null;
  counted_qty?: number | string | null;
  theoretical_qty?: number | string | null;
}

interface ScanEntry {
  id: string;
  time: string;
  code: string;
  message: string;
  ok: boolean;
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

function toNumber(value: number | string | null | undefined): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string") {
    const parsed = Number(value.trim());
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function getPickingLabel(p: PickingRow): string {
  const candidate = String(p.name ?? p.reference ?? p.picking_number ?? "").trim();
  return candidate.length > 0 ? candidate : p.id;
}

function getLocationLabel(loc: LocationRow): string {
  const candidate = String(loc.complete_name ?? loc.name ?? loc.code ?? "").trim();
  return candidate.length > 0 ? candidate : loc.id;
}

function getProductLabel(prod: ProductRow): string {
  const name = String(prod.name ?? "").trim();
  const code = String(prod.sku ?? prod.default_code ?? "").trim();
  if (code && name) return code + " — " + name;
  return name || code || prod.id;
}

function getMoveProductId(m: StockMoveRow): string | null {
  return extractRelationId(m.catalog_product_id) ?? extractRelationId(m.product_id);
}

function getMoveDemand(m: StockMoveRow): number {
  if (m.qty_demand !== undefined && m.qty_demand !== null) return toNumber(m.qty_demand);
  return toNumber(m.quantity);
}

function getMoveDone(m: StockMoveRow): number {
  if (m.qty_done !== undefined && m.qty_done !== null) return toNumber(m.qty_done);
  return 0;
}

function nowTimeLabel(): string {
  const d = new Date();
  return (
    String(d.getHours()).padStart(2, "0") +
    ":" +
    String(d.getMinutes()).padStart(2, "0") +
    ":" +
    String(d.getSeconds()).padStart(2, "0")
  );
}

function isTransferablePicking(p: PickingRow): boolean {
  const st = String(p.status ?? "").trim().toLowerCase();
  return st === "ready" || st === "draft" || st === "waiting";
}

function isDraftAdjustment(a: AdjustmentRow): boolean {
  const st = String(a.status ?? "").trim().toLowerCase();
  return st !== "done" && st !== "applied" && st !== "cancelled";
}

const { h, Fragment, mount, useState, useEffect, useMemo, useRef } = sm.ui;

function BarcodeScannerApp() {
  const [mode, setMode] = useState<ScannerMode>("transfer");
  const [barcodeInput, setBarcodeInput] = useState("");
  const [scanLog, setScanLog] = useState<ScanEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [pickings, setPickings] = useState<PickingRow[]>([]);
  const [moves, setMoves] = useState<StockMoveRow[]>([]);
  const [locations, setLocations] = useState<LocationRow[]>([]);
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [lots, setLots] = useState<LotRow[]>([]);
  const [quants, setQuants] = useState<QuantRow[]>([]);
  const [adjustments, setAdjustments] = useState<AdjustmentRow[]>([]);

  const [selectedPickingId, setSelectedPickingId] = useState("");
  const [qtyEdits, setQtyEdits] = useState<Record<string, number>>({});
  const [activeLocationId, setActiveLocationId] = useState<string>("");
  const [activeLotName, setActiveLotName] = useState<string>("");

  const [countProductId, setCountProductId] = useState<string>("");
  const [countLocationId, setCountLocationId] = useState<string>("");
  const [countLotName, setCountLotName] = useState<string>("");
  const [countQty, setCountQty] = useState<string>("0");
  const [selectedAdjId, setSelectedAdjId] = useState<string>("");

  const inputRef = useRef<HTMLInputElement | null>(null);

  function pushLog(code: string, message: string, ok: boolean) {
    const entry: ScanEntry = {
      id: String(Date.now()) + "-" + String(Math.random()),
      time: nowTimeLabel(),
      code,
      message,
      ok,
    };
    setScanLog((prev) => [entry, ...prev].slice(0, 20));
  }

  async function loadProducts(): Promise<ProductRow[]> {
    const collected: ProductRow[] = [];
    const seen = new Set<string>();
    const sources = ["products.product", "products.product_variant", "sales.product"];
    for (const src of sources) {
      try {
        const res = await sm.data.list(src, { limit: 200 });
        const rows = Array.isArray(res?.data) ? (res.data as ProductRow[]) : [];
        for (const r of rows) {
          if (!r || !r.id || seen.has(r.id)) continue;
          seen.add(r.id);
          collected.push(r);
        }
      } catch {
        // Optional cross-app model may not be populated yet
      }
    }
    return collected;
  }

  async function loadAll() {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [pkRes, locRes, mvRes, loadedProducts] = await Promise.all([
        sm.data.list("stock_picking", { limit: 200, sort: "-scheduled_date" }),
        sm.data.list("stock_location", { limit: 200 }),
        sm.data.list("stock_move", { limit: 200 }),
        loadProducts(),
      ]);
      const pkRows = (Array.isArray(pkRes?.data) ? (pkRes.data as PickingRow[]) : []).filter(
        isTransferablePicking,
      );
      const locRows = Array.isArray(locRes?.data) ? (locRes.data as LocationRow[]) : [];
      const mvRows = Array.isArray(mvRes?.data) ? (mvRes.data as StockMoveRow[]) : [];

      setPickings(pkRows);
      setLocations(locRows);
      setMoves(mvRows);
      setProducts(loadedProducts);

      setSelectedPickingId((prev) => {
        if (prev && pkRows.some((p) => p.id === prev)) return prev;
        return pkRows[0]?.id ?? "";
      });
      setCountLocationId((prev) => (prev ? prev : locRows[0]?.id ?? ""));
      setCountProductId((prev) => (prev ? prev : loadedProducts[0]?.id ?? ""));

      try {
        const lotRes = await sm.data.list("stock_lot", { limit: 200 });
        setLots(Array.isArray(lotRes?.data) ? (lotRes.data as LotRow[]) : []);
      } catch {
        setLots([]);
      }
      try {
        const qRes = await sm.data.list("stock_quant", { limit: 200 });
        setQuants(Array.isArray(qRes?.data) ? (qRes.data as QuantRow[]) : []);
      } catch {
        setQuants([]);
      }
      try {
        const adjRes = await sm.data.list("inventory_adjustment", { limit: 100 });
        const adjRows = Array.isArray(adjRes?.data) ? (adjRes.data as AdjustmentRow[]) : [];
        setAdjustments(adjRows);
      } catch {
        setAdjustments([]);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to load barcode scanner data";
      setErrorMsg(msg);
      void sm.ui.toast(msg, "error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  const productMap = useMemo(() => {
    const map: Record<string, ProductRow> = {};
    for (const p of products) map[p.id] = p;
    return map;
  }, [products]);

  const locationMap = useMemo(() => {
    const map: Record<string, LocationRow> = {};
    for (const l of locations) map[l.id] = l;
    return map;
  }, [locations]);

  const lotMap = useMemo(() => {
    const map: Record<string, LotRow> = {};
    for (const l of lots) map[l.id] = l;
    return map;
  }, [lots]);

  const selectedPicking = useMemo(() => {
    return pickings.find((p) => p.id === selectedPickingId) ?? null;
  }, [pickings, selectedPickingId]);

  const pickingMoves = useMemo(() => {
    if (!selectedPickingId) return [];
    return moves.filter((m) => extractRelationId(m.picking_id) === selectedPickingId);
  }, [moves, selectedPickingId]);

  const dirtyMoveIds = useMemo(() => {
    return Object.keys(qtyEdits);
  }, [qtyEdits]);

  const draftAdjustments = useMemo(() => {
    return adjustments.filter(isDraftAdjustment);
  }, [adjustments]);

  const matchedQuant = useMemo(() => {
    if (!countProductId || !countLocationId) return null;
    for (const q of quants) {
      const prodId = extractRelationId(q.catalog_product_id) ?? extractRelationId(q.product_id);
      const locId = extractRelationId(q.location_id);
      if (prodId === countProductId && locId === countLocationId) {
        return q;
      }
    }
    return null;
  }, [quants, countProductId, countLocationId]);

  function getDisplayedDone(move: StockMoveRow): number {
    if (move.id in qtyEdits) return qtyEdits[move.id] ?? 0;
    return getMoveDone(move);
  }

  function setMoveDoneLocal(moveId: string, nextVal: number) {
    const safeVal = Math.max(0, nextVal);
    setQtyEdits((prev) => ({ ...prev, [moveId]: safeVal }));
  }

  function findLocationByCode(code: string): LocationRow | null {
    const lower = code.toLowerCase();
    for (const loc of locations) {
      const bc = String(loc.barcode ?? "").trim().toLowerCase();
      const cn = String(loc.complete_name ?? "").trim().toLowerCase();
      const nm = String(loc.name ?? "").trim().toLowerCase();
      const cd = String(loc.code ?? "").trim().toLowerCase();
      if ((bc && bc === lower) || (cn && cn === lower) || (cd && cd === lower) || (nm && nm === lower)) {
        return loc;
      }
    }
    return null;
  }

  function findProductByCode(code: string): ProductRow | null {
    const lower = code.toLowerCase();
    for (const prod of products) {
      const bc = String(prod.barcode ?? "").trim().toLowerCase();
      const sku = String(prod.sku ?? "").trim().toLowerCase();
      const dc = String(prod.default_code ?? "").trim().toLowerCase();
      const nm = String(prod.name ?? "").trim().toLowerCase();
      if ((bc && bc === lower) || (sku && sku === lower) || (dc && dc === lower) || (nm && nm === lower)) {
        return prod;
      }
    }
    return null;
  }

  function findLotByCode(code: string): LotRow | null {
    const lower = code.toLowerCase();
    for (const lot of lots) {
      const bc = String(lot.barcode ?? "").trim().toLowerCase();
      const nm = String(lot.name ?? "").trim().toLowerCase();
      if ((bc && bc === lower) || (nm && nm === lower)) return lot;
    }
    return null;
  }

  function handleScanSubmit(e: Event) {
    e.preventDefault();
    const raw = barcodeInput.trim();
    if (!raw) return;
    setBarcodeInput("");

    const locMatch = findLocationByCode(raw);
    if (locMatch) {
      const label = getLocationLabel(locMatch);
      setActiveLocationId(locMatch.id);
      setCountLocationId(locMatch.id);
      pushLog(raw, "Location scanned: " + label, true);
      void sm.ui.toast("Location: " + label, "success");
      return;
    }

    const lotMatch = findLotByCode(raw);
    if (lotMatch) {
      const label = String(lotMatch.name ?? lotMatch.barcode ?? lotMatch.id);
      setActiveLotName(label);
      setCountLotName(label);
      pushLog(raw, "Lot scanned: " + label, true);
      void sm.ui.toast("Lot: " + label, "success");
      return;
    }

    const prodMatch = findProductByCode(raw);
    if (prodMatch) {
      const prodLabel = getProductLabel(prodMatch);
      if (mode === "cycle_count") {
        setCountProductId(prodMatch.id);
        pushLog(raw, "Selected for cycle count: " + prodLabel, true);
        void sm.ui.toast("Product: " + prodLabel, "success");
        return;
      }
      if (!selectedPicking) {
        pushLog(raw, "No active picking selected for " + prodLabel, false);
        void sm.ui.toast("Select a transfer first", "error");
        return;
      }
      const targetMove = pickingMoves.find((m) => {
        const pid = getMoveProductId(m);
        const vid = extractRelationId(m.variant_id);
        return pid === prodMatch.id || vid === prodMatch.id;
      });
      if (!targetMove) {
        pushLog(raw, "Product not on picking: " + prodLabel, false);
        void sm.ui.toast(prodLabel + " is not in this transfer", "error");
        return;
      }
      const nextDone = getDisplayedDone(targetMove) + 1;
      setMoveDoneLocal(targetMove.id, nextDone);
      pushLog(raw, "+1 " + prodLabel + " (done: " + nextDone + ")", true);
      void sm.ui.toast(prodLabel + " → " + nextDone, "success");
      return;
    }

    pushLog(raw, "No matching location, lot, or product found", false);
    void sm.ui.toast("Unknown barcode: " + raw, "error");
  }

  async function saveDirtyMoves(): Promise<boolean> {
    if (dirtyMoveIds.length === 0) return true;
    try {
      for (const moveId of dirtyMoveIds) {
        const nextQty = qtyEdits[moveId] ?? 0;
        await sm.data.update("stock_move", moveId, { qty_done: nextQty });
      }
      setMoves((prev) =>
        prev.map((m) => (m.id in qtyEdits ? { ...m, qty_done: qtyEdits[m.id] } : m)),
      );
      setQtyEdits({});
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save move quantities";
      setErrorMsg(msg);
      void sm.ui.toast(msg, "error");
      return false;
    }
  }

  async function handleSaveProgress() {
    if (busy || dirtyMoveIds.length === 0) return;
    setBusy(true);
    setErrorMsg(null);
    const ok = await saveDirtyMoves();
    if (ok) {
      void sm.ui.toast("Move quantities saved", "success");
      pushLog("SAVE", "Saved updated quantities", true);
    }
    setBusy(false);
  }

  async function handleValidatePicking() {
    if (busy || !selectedPicking) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const saved = await saveDirtyMoves();
      if (!saved) {
        setBusy(false);
        return;
      }
      await sm.actions.run("stock_picking", "validate_picking", {
        id: selectedPicking.id,
        input: {
          backorderPolicy: selectedPicking.backorder_policy ?? undefined,
        },
      });
      const label = getPickingLabel(selectedPicking);
      void sm.ui.toast("Transfer " + label + " validated", "success");
      pushLog("VALIDATE", "Validated " + label, true);
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to validate transfer";
      setErrorMsg(msg);
      void sm.ui.toast(msg, "error");
    } finally {
      setBusy(false);
    }
  }

  function handleSelectAdjustment(adjId: string) {
    setSelectedAdjId(adjId);
    const adj = adjustments.find((a) => a.id === adjId);
    if (!adj) return;
    const pid = extractRelationId(adj.catalog_product_id) ?? extractRelationId(adj.product_id);
    const lid = extractRelationId(adj.location_id);
    const lotId = extractRelationId(adj.lot_id);
    if (pid) setCountProductId(pid);
    if (lid) setCountLocationId(lid);
    if (lotId && lotMap[lotId]?.name) setCountLotName(String(lotMap[lotId].name));
    if (adj.counted_qty !== undefined && adj.counted_qty !== null) {
      setCountQty(String(adj.counted_qty));
    }
  }

  async function handleApplyCycleCount() {
    if (busy) return;
    const parsedCounted = Number(countQty);
    if (!Number.isFinite(parsedCounted) || parsedCounted < 0) {
      void sm.ui.toast("Enter a valid non-negative counted quantity", "error");
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      let targetAdjId = selectedAdjId;
      if (!targetAdjId) {
        if (!countProductId || !countLocationId) {
          void sm.ui.toast("Select a product and location first", "error");
          setBusy(false);
          return;
        }
        const payload: Record<string, string | number> = {
          product_id: countProductId,
          catalog_product_id: countProductId,
          location_id: countLocationId,
          counted_qty: parsedCounted,
          status: "draft",
        };
        const created = (await sm.data.create("inventory_adjustment", payload)) as { id?: string; data?: { id?: string } } | null;
        targetAdjId = String(created?.id ?? created?.data?.id ?? "");
      }
      if (!targetAdjId) {
        throw new Error("Could not resolve inventory adjustment record ID");
      }
      await sm.actions.run("inventory_adjustment", "apply_inventory_adjustment", {
        id: targetAdjId,
        input: {
          counted_qty: parsedCounted,
          lot_name: countLotName.trim() || undefined,
        },
      });
      void sm.ui.toast("Inventory adjustment applied", "success");
      pushLog("COUNT", "Applied cycle count (" + parsedCounted + ")", true);
      setSelectedAdjId("");
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to apply cycle count";
      setErrorMsg(msg);
      void sm.ui.toast(msg, "error");
    } finally {
      setBusy(false);
    }
  }

  const activeLocation = activeLocationId ? locationMap[activeLocationId] ?? null : null;
  const onHandQty = matchedQuant
    ? toNumber(matchedQuant.on_hand_qty ?? matchedQuant.quantity)
    : 0;

  return (
    <Fragment>
      <div className="bc-app">
        <header className="bc-header">
          <div className="bc-title-group">
            <h1 className="bc-title">Barcode Scanner</h1>
          </div>
          <div className="bc-tabs">
            <button
              type="button"
              className={"bc-tab" + (mode === "transfer" ? " active" : "")}
              onClick={() => setMode("transfer")}
            >
              Transfer (Picking)
            </button>
            <button
              type="button"
              className={"bc-tab" + (mode === "cycle_count" ? " active" : "")}
              onClick={() => setMode("cycle_count")}
            >
              Cycle Count (Adjustment)
            </button>
            <button
              type="button"
              className="bc-btn"
              disabled={loading || busy}
              onClick={() => void loadAll()}
            >
              {loading ? "Loading..." : "Refresh"}
            </button>
          </div>
        </header>

        <form className="bc-scan-bar" onSubmit={handleScanSubmit}>
          <input
            ref={inputRef}
            type="text"
            className="bc-scan-input"
            placeholder="Scan barcode (location, product/variant, or lot)..."
            value={barcodeInput}
            onInput={(e: Event) => setBarcodeInput((e.target as HTMLInputElement).value)}
          />
          <button type="submit" className="bc-btn-primary" disabled={busy}>
            Scan
          </button>
        </form>

        {activeLocation || activeLotName ? (
          <div className="bc-chips">
            {activeLocation ? (
              <span className="bc-chip bc-chip-loc">
                <span>{"Location: " + getLocationLabel(activeLocation)}</span>
                <button
                  type="button"
                  className="bc-chip-clear"
                  onClick={() => setActiveLocationId("")}
                >
                  ×
                </button>
              </span>
            ) : null}
            {activeLotName ? (
              <span className="bc-chip bc-chip-lot">
                <span>{"Lot: " + activeLotName}</span>
                <button
                  type="button"
                  className="bc-chip-clear"
                  onClick={() => setActiveLotName("")}
                >
                  ×
                </button>
              </span>
            ) : null}
          </div>
        ) : null}

        {errorMsg ? (
          <div className="bc-error" role="alert">
            <span>{errorMsg}</span>
            <button type="button" className="bc-btn" onClick={() => setErrorMsg(null)}>Dismiss</button>
          </div>
        ) : null}

        <div className="bc-grid">
          {mode === "transfer" ? (
            <section className="bc-panel">
              <div className="bc-panel-header">
                <span>Transfer Picking</span>
                <span>{pickingMoves.length + " lines"}</span>
              </div>
              <div className="bc-panel-body">
                <div className="bc-field">
                  <label>Select Picking</label>
                  <select
                    className="bc-select"
                    value={selectedPickingId}
                    onChange={(e: Event) => {
                      setSelectedPickingId((e.target as HTMLSelectElement).value);
                      setQtyEdits({});
                    }}
                  >
                    {pickings.length === 0 ? (
                      <option value="">No open pickings available</option>
                    ) : (
                      pickings.map((p) => (
                        <option key={p.id} value={p.id}>
                          {getPickingLabel(p) + " (" + String(p.status ?? "draft") + ")"}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                {!selectedPicking ? (
                  <div className="bc-empty">No ready, waiting, or draft pickings found.</div>
                ) : pickingMoves.length === 0 ? (
                  <div className="bc-empty">This picking has no stock move lines yet.</div>
                ) : (
                  <div className="bc-moves-list">
                    {pickingMoves.map((move) => {
                      const prodId = getMoveProductId(move);
                      const prod = prodId ? productMap[prodId] : undefined;
                      const prodLabel = prod ? getProductLabel(prod) : prodId ?? move.id;
                      const demand = getMoveDemand(move);
                      const done = getDisplayedDone(move);
                      const isComplete = demand > 0 && done >= demand;
                      const isDirty = move.id in qtyEdits;
                      const srcId = extractRelationId(move.src_location_id);
                      const dstId = extractRelationId(move.dst_location_id);
                      const srcLabel = srcId && locationMap[srcId] ? getLocationLabel(locationMap[srcId]) : "";
                      const dstLabel = dstId && locationMap[dstId] ? getLocationLabel(locationMap[dstId]) : "";
                      const routeText = srcLabel && dstLabel ? srcLabel + " → " + dstLabel : "";
                      return (
                        <div
                          key={move.id}
                          className={
                            "bc-move-card" +
                            (isComplete ? " is-complete" : "") +
                            (isDirty ? " is-dirty" : "")
                          }
                        >
                          <div className="bc-move-info">
                            <span className="bc-move-title">{prodLabel}</span>
                            {routeText ? <span className="bc-move-sub">{routeText}</span> : null}
                          </div>
                          <div className="bc-stepper">
                            <button
                              type="button"
                              className="bc-step-btn"
                              aria-label="Decrease done quantity"
                              onClick={() => setMoveDoneLocal(move.id, done - 1)}
                            >
                              −
                            </button>
                            <input
                              type="number"
                              min={0}
                              className="bc-qty-input"
                              value={String(done)}
                              onInput={(e: Event) =>
                                setMoveDoneLocal(move.id, toNumber((e.target as HTMLInputElement).value))
                              }
                            />
                            <button
                              type="button"
                              className="bc-step-btn"
                              aria-label="Increase done quantity"
                              onClick={() => setMoveDoneLocal(move.id, done + 1)}
                            >
                              +
                            </button>
                            <span className="bc-demand-label">{"/ " + demand}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="bc-actions-bar">
                  <button
                    type="button"
                    className="bc-btn"
                    disabled={busy || dirtyMoveIds.length === 0}
                    onClick={() => void handleSaveProgress()}
                  >
                    {busy ? "Saving..." : "Save Progress (" + dirtyMoveIds.length + ")"}
                  </button>
                  <button
                    type="button"
                    className="bc-btn-primary"
                    disabled={busy || !selectedPicking}
                    onClick={() => void handleValidatePicking()}
                  >
                    {busy ? "Validating..." : "Validate Transfer"}
                  </button>
                </div>
              </div>
            </section>
          ) : (
            <section className="bc-panel">
              <div className="bc-panel-header">
                <span>Cycle Count (Inventory Adjustment)</span>
                <span>{draftAdjustments.length + " draft"}</span>
              </div>
              <div className="bc-panel-body">
                {draftAdjustments.length > 0 ? (
                  <div className="bc-field">
                    <label>Existing Draft Adjustment (Optional)</label>
                    <select
                      className="bc-select"
                      value={selectedAdjId}
                      onChange={(e: Event) => handleSelectAdjustment((e.target as HTMLSelectElement).value)}
                    >
                      <option value="">+ Create new adjustment from selection</option>
                      {draftAdjustments.map((adj) => (
                        <option key={adj.id} value={adj.id}>
                          {String(adj.name ?? adj.reference ?? adj.id)}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}

                <div className="bc-form-grid">
                  <div className="bc-field">
                    <label>Location</label>
                    <select
                      className="bc-select"
                      value={countLocationId}
                      onChange={(e: Event) => setCountLocationId((e.target as HTMLSelectElement).value)}
                    >
                      {locations.length === 0 ? (
                        <option value="">No locations found</option>
                      ) : (
                        locations.map((loc) => (
                          <option key={loc.id} value={loc.id}>
                            {getLocationLabel(loc)}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                  <div className="bc-field">
                    <label>Product / Variant</label>
                    <select
                      className="bc-select"
                      value={countProductId}
                      onChange={(e: Event) => setCountProductId((e.target as HTMLSelectElement).value)}
                    >
                      {products.length === 0 ? (
                        <option value="">No products found</option>
                      ) : (
                        products.map((prod) => (
                          <option key={prod.id} value={prod.id}>
                            {getProductLabel(prod)}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                  <div className="bc-field">
                    <label>Lot / Serial (Optional)</label>
                    <input
                      type="text"
                      className="bc-input"
                      placeholder="Lot name or barcode"
                      value={countLotName}
                      onInput={(e: Event) => setCountLotName((e.target as HTMLInputElement).value)}
                    />
                  </div>
                  <div className="bc-field">
                    <label>Counted Quantity</label>
                    <input
                      type="number"
                      min={0}
                      className="bc-input"
                      value={countQty}
                      onInput={(e: Event) => setCountQty((e.target as HTMLInputElement).value)}
                    />
                  </div>
                </div>

                <div className="bc-quant-banner">
                  <span>Current System On-Hand Quantity</span>
                  <span className="bc-quant-val">{onHandQty}</span>
                </div>

                <div className="bc-actions-bar">
                  <button
                    type="button"
                    className="bc-btn"
                    disabled={busy}
                    onClick={() => setCountQty(String(onHandQty))}
                  >
                    Match On-Hand
                  </button>
                  <button
                    type="button"
                    className="bc-btn-primary"
                    disabled={busy || (!selectedAdjId && (!countProductId || !countLocationId))}
                    onClick={() => void handleApplyCycleCount()}
                  >
                    {busy ? "Applying..." : "Apply Cycle Count"}
                  </button>
                </div>
              </div>
            </section>
          )}

          <aside className="bc-panel">
            <div className="bc-panel-header">
              <span>Scan Activity</span>
              <span>{scanLog.length}</span>
            </div>
            <div className="bc-panel-body">
              {scanLog.length === 0 ? (
                <div className="bc-empty">Scan a barcode to begin.</div>
              ) : (
                <div className="bc-log-list">
                  {scanLog.map((entry) => (
                    <div
                      key={entry.id}
                      className={"bc-log-item " + (entry.ok ? "bc-log-ok" : "bc-log-warn")}
                    >
                      <span className="bc-log-time">{entry.time + " · " + entry.code}</span>
                      <span>{entry.message}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>
    </Fragment>
  );
}

const root = document.getElementById("barcode-scanner-root");
if (root) {
  mount(BarcodeScannerApp, root);
}
`.trim();
