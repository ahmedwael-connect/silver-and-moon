export const bankReconciliationCss = `
* { box-sizing: border-box; }
.recon-app {
  display: flex;
  flex-direction: column;
  gap: 0.875rem;
  padding: 1rem;
  min-height: 100%;
  background: var(--sm-bg, #f8fafc);
  color: var(--sm-fg, #0f172a);
  font-family: system-ui, -apple-system, sans-serif;
}
.recon-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}
.recon-title-group {
  display: flex;
  align-items: center;
  gap: 0.625rem;
}
.recon-title {
  margin: 0;
  font-size: 1.15rem;
  font-weight: 700;
}
.recon-badge {
  font-size: 0.75rem;
  font-weight: 600;
  padding: 0.2rem 0.6rem;
  border-radius: 9999px;
  background: rgba(14, 165, 233, 0.14);
  color: #0369a1;
}
.recon-badge-ok {
  background: rgba(16, 185, 129, 0.14);
  color: #047857;
}
.recon-error {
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
.recon-workspace {
  display: grid;
  grid-template-columns: minmax(280px, 340px) 1fr;
  gap: 1rem;
  align-items: start;
}
@media (max-width: 860px) {
  .recon-workspace {
    grid-template-columns: 1fr;
  }
}
.recon-panel {
  background: var(--sm-card, #ffffff);
  border: 1px solid var(--sm-border, #e2e8f0);
  border-radius: 0.75rem;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
.recon-panel-header {
  padding: 0.75rem 1rem;
  border-bottom: 1px solid var(--sm-border, #e2e8f0);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  font-size: 0.875rem;
  font-weight: 700;
}
.recon-list {
  display: flex;
  flex-direction: column;
  max-height: 70vh;
  overflow-y: auto;
}
.recon-line-btn {
  width: 100%;
  text-align: start;
  border: none;
  border-bottom: 1px solid var(--sm-border, #e2e8f0);
  border-inline-start: 3px solid transparent;
  background: transparent;
  color: inherit;
  padding: 0.75rem 0.875rem;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}
.recon-line-btn:last-child {
  border-bottom: none;
}
.recon-line-btn:hover {
  background: var(--sm-muted, rgba(148, 163, 184, 0.08));
}
.recon-line-btn.active {
  border-inline-start-color: var(--sm-primary, #0284c7);
  background: rgba(14, 165, 233, 0.08);
}
.recon-line-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}
.recon-line-ref {
  font-weight: 600;
  font-size: 0.875rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.recon-line-date {
  font-size: 0.75rem;
  color: var(--sm-muted-fg, #64748b);
}
.recon-amt {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.recon-amt-in { color: #047857; }
.recon-amt-out { color: #b91c1c; }
.recon-detail {
  padding: 1rem;
  display: flex;
  flex-direction: column;
  gap: 1.15rem;
}
.recon-selected-card {
  border: 1px solid var(--sm-border, #e2e8f0);
  border-radius: 0.625rem;
  padding: 0.875rem 1rem;
  background: var(--sm-bg, #f8fafc);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}
.recon-selected-meta {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
}
.recon-selected-label {
  font-size: 0.72rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--sm-muted-fg, #64748b);
  font-weight: 600;
}
.recon-selected-ref {
  font-size: 1rem;
  font-weight: 700;
}
.recon-selected-amt {
  font-size: 1.25rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.recon-section {
  display: flex;
  flex-direction: column;
  gap: 0.625rem;
}
.recon-section-title {
  margin: 0;
  font-size: 0.85rem;
  font-weight: 700;
  color: var(--sm-muted-fg, #475569);
  text-transform: uppercase;
  letter-spacing: 0.03em;
}
.recon-invoice-list {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}
.recon-invoice-row {
  border: 1px solid var(--sm-border, #e2e8f0);
  border-radius: 0.625rem;
  padding: 0.7rem 0.875rem;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}
.recon-invoice-row.is-match {
  border-color: #10b981;
  background: rgba(16, 185, 129, 0.08);
}
.recon-invoice-info {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
}
.recon-invoice-num {
  font-weight: 700;
  font-size: 0.9rem;
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
}
.recon-invoice-sub {
  font-size: 0.78rem;
  color: var(--sm-muted-fg, #64748b);
}
.recon-invoice-actions {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}
.recon-match-pill {
  font-size: 0.7rem;
  font-weight: 700;
  padding: 0.12rem 0.45rem;
  border-radius: 9999px;
  background: #10b981;
  color: #ffffff;
}
.recon-writeoff-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.recon-btn-primary {
  padding: 0.45rem 0.875rem;
  border: none;
  border-radius: 0.5rem;
  background: var(--sm-primary, #0284c7);
  color: #ffffff;
  font-size: 0.82rem;
  font-weight: 600;
  cursor: pointer;
}
.recon-btn-primary:hover {
  opacity: 0.92;
}
.recon-btn-primary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.recon-btn-secondary {
  padding: 0.45rem 0.85rem;
  border: 1px solid var(--sm-border, #cbd5e1);
  border-radius: 0.5rem;
  background: var(--sm-card, #ffffff);
  color: inherit;
  font-size: 0.82rem;
  font-weight: 600;
  cursor: pointer;
}
.recon-btn-secondary:hover {
  border-color: var(--sm-primary, #0284c7);
}
.recon-btn-secondary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.recon-empty {
  text-align: center;
  padding: 2.5rem 1.25rem;
  color: var(--sm-muted-fg, #64748b);
  border: 1px dashed var(--sm-border, #cbd5e1);
  border-radius: 0.75rem;
  background: var(--sm-card, #ffffff);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.4rem;
}
.recon-empty-title {
  font-size: 1rem;
  font-weight: 700;
  color: var(--sm-fg, #0f172a);
}
`.trim();

export const bankReconciliationHtml = `<div id="bank-recon-root"></div>`;

export const bankReconciliationTsx = `
interface BankStatementLineRow {
  id: string;
  date?: string;
  payment_ref?: string;
  description?: string;
  amount?: string | number;
  is_reconciled?: boolean;
  reconciled?: boolean;
  status?: string;
  partner_name?: string;
}

interface InvoiceRow {
  id: string;
  invoice_number?: string;
  invoice_date?: string;
  due_date?: string;
  status?: string;
  total?: string | number;
  balance_due?: string | number;
  amount_paid?: string | number;
}

interface ReconciliationModelRow {
  id: string;
  name?: string;
  label?: string;
  rule_type?: string;
}

function toCents(value: string | number | undefined | null): number {
  const raw = String(value ?? "0").trim();
  const match = /^(-?)(\\d+)(?:\\.(\\d+))?/.exec(raw);
  if (!match) return 0;
  const sign = match[1] === "-" ? -1 : 1;
  const whole = Number(match[2] ?? "0");
  const fracRaw = match[3] ?? "";
  const padded = (fracRaw + "000").slice(0, 3);
  const firstTwo = Number(padded.slice(0, 2));
  const third = Number(padded.slice(2, 3));
  const roundedFrac = third >= 5 ? firstTwo + 1 : firstTwo;
  return sign * (whole * 100 + roundedFrac);
}

function formatCents(cents: number): string {
  const neg = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, "0");
  return (neg ? "-" : "") + String(whole) + "." + frac;
}

function isLineUnreconciled(line: BankStatementLineRow): boolean {
  if (line.is_reconciled === true || line.reconciled === true) return false;
  const st = String(line.status ?? "").trim().toLowerCase();
  if (st === "reconciled" || st === "matched" || st === "done") return false;
  return true;
}

function getInvoiceOpenCents(inv: InvoiceRow): number {
  if (inv.balance_due !== undefined && inv.balance_due !== null && String(inv.balance_due).trim() !== "") {
    return toCents(inv.balance_due);
  }
  const total = toCents(inv.total);
  const paid = toCents(inv.amount_paid);
  return Math.max(0, total - paid);
}

function isInvoiceOpen(inv: InvoiceRow): boolean {
  const st = String(inv.status ?? "").trim().toLowerCase();
  if (st === "paid" || st === "void" || st === "cancelled" || st === "draft") return false;
  if (st === "posted" || st === "open" || st === "partial" || st === "sent") return true;
  return getInvoiceOpenCents(inv) > 0;
}

function getLineRef(line: BankStatementLineRow): string {
  const ref = String(line.payment_ref ?? line.description ?? "").trim();
  return ref.length > 0 ? ref : line.id;
}

const { h, Fragment, mount, useState, useEffect, useMemo } = sm.ui;

function BankReconciliationApp() {
  const [lines, setLines] = useState<BankStatementLineRow[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [models, setModels] = useState<ReconciliationModelRow[]>([]);
  const [selectedLineId, setSelectedLineId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function loadAll() {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [lineRes, invRes] = await Promise.all([
        sm.data.list("bank_statement_line", { limit: 100, sort: "date" }),
        sm.data.list("invoice", { limit: 100, sort: "-invoice_date" }),
      ]);

      const rawLines = Array.isArray(lineRes?.data) ? (lineRes.data as BankStatementLineRow[]) : [];
      const unreconciled = rawLines.filter(isLineUnreconciled);
      setLines(unreconciled);

      const rawInvoices = Array.isArray(invRes?.data) ? (invRes.data as InvoiceRow[]) : [];
      setInvoices(rawInvoices.filter(isInvoiceOpen));

      setSelectedLineId((prev) => {
        if (prev && unreconciled.some((l) => l.id === prev)) return prev;
        return unreconciled[0]?.id ?? "";
      });

      try {
        const modelRes = await sm.data.list("reconciliation_model", { limit: 50 });
        const rawModels = Array.isArray(modelRes?.data)
          ? (modelRes.data as ReconciliationModelRow[])
          : [];
        setModels(rawModels);
      } catch {
        setModels([]);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to load reconciliation data";
      setErrorMsg(msg);
      void sm.ui.toast(msg, "error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  const selectedLine = useMemo(() => {
    return lines.find((l) => l.id === selectedLineId) ?? null;
  }, [lines, selectedLineId]);

  const sortedInvoices = useMemo(() => {
    if (!selectedLine) return [];
    const targetAbsCents = Math.abs(toCents(selectedLine.amount));
    const list = invoices.map((inv) => {
      const openCents = getInvoiceOpenCents(inv);
      const exactMatch = targetAbsCents > 0 && Math.abs(openCents) === targetAbsCents;
      return { inv, openCents, exactMatch };
    });
    list.sort((a, b) => {
      if (a.exactMatch !== b.exactMatch) return a.exactMatch ? -1 : 1;
      const diffA = Math.abs(Math.abs(a.openCents) - targetAbsCents);
      const diffB = Math.abs(Math.abs(b.openCents) - targetAbsCents);
      return diffA - diffB;
    });
    return list;
  }, [invoices, selectedLine]);

  async function runReconcile(
    line: BankStatementLineRow,
    input: { invoiceId?: string; reconciliationModelId?: string },
    label: string,
    key: string,
  ) {
    if (busyKey) return;
    setBusyKey(key);
    setErrorMsg(null);
    try {
      await sm.actions.run("bank_statement_line", "reconcile_statement_line", {
        id: line.id,
        input,
      });
      void sm.ui.toast(label + " reconciled successfully", "success");
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Reconciliation failed";
      setErrorMsg(msg);
      void sm.ui.toast(msg, "error");
    } finally {
      setBusyKey(null);
    }
  }

  const selectedAmountCents = selectedLine ? toCents(selectedLine.amount) : 0;

  return (
    <Fragment>
      <div className="recon-app">
        <header className="recon-header">
          <div className="recon-title-group">
            <h1 className="recon-title">Bank Reconciliation</h1>
            <span className={"recon-badge" + (lines.length === 0 ? " recon-badge-ok" : "")}>
              {lines.length === 0 ? "All reconciled" : lines.length + " unreconciled"}
            </span>
          </div>
          <button
            type="button"
            className="recon-btn-secondary"
            disabled={loading || busyKey !== null}
            onClick={() => void loadAll()}
          >
            {loading ? "Refreshing..." : "Refresh"}
          </button>
        </header>

        {errorMsg ? (
          <div className="recon-error" role="alert">
            <span>{errorMsg}</span>
            <button type="button" className="recon-btn-secondary" onClick={() => setErrorMsg(null)}>
              Dismiss
            </button>
          </div>
        ) : null}

        {!loading && lines.length === 0 ? (
          <div className="recon-empty">
            <div className="recon-empty-title">All caught up!</div>
            <div>Every bank statement line has been reconciled.</div>
          </div>
        ) : (
          <div className="recon-workspace">
            <aside className="recon-panel">
              <div className="recon-panel-header">
                <span>Unreconciled Lines</span>
                <span>{lines.length}</span>
              </div>
              <div className="recon-list">
                {loading && lines.length === 0 ? (
                  <div className="recon-detail">Loading bank statement lines...</div>
                ) : (
                  lines.map((line) => {
                    const amtCents = toCents(line.amount);
                    const isActive = line.id === selectedLineId;
                    return (
                      <button
                        key={line.id}
                        type="button"
                        className={"recon-line-btn" + (isActive ? " active" : "")}
                        onClick={() => setSelectedLineId(line.id)}
                      >
                        <div className="recon-line-top">
                          <span className="recon-line-ref">{getLineRef(line)}</span>
                          <span className={"recon-amt " + (amtCents < 0 ? "recon-amt-out" : "recon-amt-in")}>
                            {formatCents(amtCents)}
                          </span>
                        </div>
                        <span className="recon-line-date">{line.date ?? "—"}</span>
                      </button>
                    );
                  })
                )}
              </div>
            </aside>

            <section className="recon-panel">
              <div className="recon-panel-header">
                <span>Reconciliation Workspace</span>
                {selectedLine ? <span>{selectedLine.date ?? ""}</span> : null}
              </div>
              {!selectedLine ? (
                <div className="recon-detail">Select a bank statement line to reconcile.</div>
              ) : (
                <div className="recon-detail">
                  <div className="recon-selected-card">
                    <div className="recon-selected-meta">
                      <span className="recon-selected-label">Selected Statement Line</span>
                      <span className="recon-selected-ref">{getLineRef(selectedLine)}</span>
                      {selectedLine.partner_name ? (
                        <span className="recon-line-date">{selectedLine.partner_name}</span>
                      ) : null}
                    </div>
                    <div className={"recon-selected-amt " + (selectedAmountCents < 0 ? "recon-amt-out" : "recon-amt-in")}>
                      {formatCents(selectedAmountCents)}
                    </div>
                  </div>

                  <div className="recon-section">
                    <h2 className="recon-section-title">Suggested Open Invoices</h2>
                    {sortedInvoices.length === 0 ? (
                      <div className="recon-line-date">No open invoices available to match.</div>
                    ) : (
                      <div className="recon-invoice-list">
                        {sortedInvoices.map((entry) => {
                          const inv = entry.inv;
                          const invLabel = String(inv.invoice_number ?? inv.id);
                          const actionKey = "inv:" + inv.id;
                          const isBusy = busyKey === actionKey;
                          return (
                            <div
                              key={inv.id}
                              className={"recon-invoice-row" + (entry.exactMatch ? " is-match" : "")}
                            >
                              <div className="recon-invoice-info">
                                <span className="recon-invoice-num">
                                  <span>{invLabel}</span>
                                  {entry.exactMatch ? (
                                    <span className="recon-match-pill">Exact Match</span>
                                  ) : null}
                                </span>
                                <span className="recon-invoice-sub">
                                  {"Date: " + String(inv.invoice_date ?? "—") + " · Due: " + String(inv.due_date ?? "—")}
                                </span>
                              </div>
                              <div className="recon-invoice-actions">
                                <span className="recon-amt">{formatCents(entry.openCents)}</span>
                                <button
                                  type="button"
                                  className="recon-btn-primary"
                                  disabled={busyKey !== null}
                                  onClick={() =>
                                    void runReconcile(
                                      selectedLine,
                                      { invoiceId: inv.id },
                                      "Invoice " + invLabel,
                                      actionKey,
                                    )
                                  }
                                >
                                  {isBusy ? "Matching..." : "Match"}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="recon-section">
                    <h2 className="recon-section-title">Quick Write-Off</h2>
                    {models.length === 0 ? (
                      <div className="recon-line-date">No reconciliation models configured.</div>
                    ) : (
                      <div className="recon-writeoff-grid">
                        {models.map((model) => {
                          const label = String(model.name ?? model.label ?? model.id);
                          const actionKey = "model:" + model.id;
                          const isBusy = busyKey === actionKey;
                          return (
                            <button
                              key={model.id}
                              type="button"
                              className="recon-btn-secondary"
                              disabled={busyKey !== null}
                              onClick={() =>
                                void runReconcile(
                                  selectedLine,
                                  { reconciliationModelId: model.id },
                                  label,
                                  actionKey,
                                )
                              }
                            >
                              {isBusy ? "Applying..." : label}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </Fragment>
  );
}

const root = document.getElementById("bank-recon-root");
if (root) {
  mount(BankReconciliationApp, root);
}
`.trim();
