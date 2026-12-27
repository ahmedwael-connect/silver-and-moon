export const sessionSummaryCss = `
.ss-shell {
  display: flex;
  flex-direction: column;
  gap: 0.875rem;
  font-family: system-ui, -apple-system, sans-serif;
  color: var(--sm-fg, #0f172a);
}
.ss-wrap {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 0.75rem;
}
.ss-card {
  border: 1px solid var(--sm-border, #e2e8f0);
  border-radius: 0.625rem;
  padding: 0.875rem;
  background: var(--sm-card, #ffffff);
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}
.ss-label {
  font-size: 0.75rem;
  color: var(--sm-muted-fg, #64748b);
}
.ss-val {
  font-size: 1.15rem;
  font-weight: 700;
}
.ss-val-pos {
  color: #059669;
}
.ss-val-neg {
  color: #dc2626;
}
.ss-footer {
  border: 1px solid var(--sm-border, #e2e8f0);
  border-radius: 0.625rem;
  padding: 0.875rem;
  background: var(--sm-card, #ffffff);
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 0.75rem;
}
.ss-field {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  min-width: 180px;
  font-size: 0.78rem;
  font-weight: 600;
}
.ss-input {
  padding: 0.45rem 0.65rem;
  border: 1px solid var(--sm-border, #cbd5e1);
  border-radius: 0.5rem;
  background: var(--sm-bg, #ffffff);
  color: inherit;
  font-size: 0.9rem;
}
.ss-btn-close {
  padding: 0.55rem 1rem;
  border: none;
  border-radius: 0.5rem;
  background: #0284c7;
  color: #ffffff;
  font-weight: 700;
  font-size: 0.85rem;
  cursor: pointer;
}
.ss-btn-close:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.ss-posted-badge {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  padding: 0.35rem 0.75rem;
  border-radius: 9999px;
  background: #d1fae5;
  color: #065f46;
  font-size: 0.78rem;
  font-weight: 700;
}
.ss-source-note {
  font-size: 0.72rem;
  color: var(--sm-muted-fg, #64748b);
  text-align: start;
}
`.trim();

export const sessionSummaryHtml = `<div id="session-summary-root"></div>`;

export const sessionSummaryTsx = `
interface AggregateBucket {
  payment_method?: string;
  payment_type?: string;
  total_sum?: string | number;
  amount_sum?: string | number;
  order_count?: number;
  payment_count?: number;
}

interface SessionRecord {
  id?: string;
  name?: string;
  status?: string;
  opening_cash?: string | number | null;
  closing_cash?: string | number | null;
  journal_entry_id?: string | null;
}

interface CloseActionResult {
  journal_entry_id?: string | null;
  journalEntryId?: string | null;
  data?: {
    journal_entry_id?: string | null;
    journalEntryId?: string | null;
  };
}

function toCents(value: string | number | undefined | null): number {
  const raw = String(value ?? "0").trim().replace(/,/g, "");
  if (!raw) return 0;
  const match = /^(-?)(\\d+)(?:\\.(\\d+))?$/.exec(raw);
  if (!match) return 0;
  const sign = match[1] === "-" ? -1 : 1;
  const whole = Number(match[2] ?? "0");
  const rawFrac = match[3] ?? "";
  if (rawFrac.length <= 2) {
    const frac = rawFrac.padEnd(2, "0");
    return sign * (whole * 100 + Number(frac));
  }
  const baseFrac = Number(rawFrac.slice(0, 2));
  const roundDigit = Number(rawFrac.charAt(2));
  const rounded = baseFrac + (roundDigit >= 5 ? 1 : 0);
  return sign * (whole * 100 + rounded);
}

function formatCents(cents: number): string {
  const neg = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, "0");
  return (neg ? "-" : "") + whole + "." + frac;
}

function formatCurrency(cents: number): string {
  const neg = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const whole = String(Math.floor(abs / 100)).replace(/\\B(?=(\\d{3})+(?!\\d))/g, ",");
  const frac = String(abs % 100).padStart(2, "0");
  return (neg ? "-" : "") + whole + "." + frac;
}

function readRecordId(): string | null {
  const ctx = sm.context as { recordId?: string | null };
  const id = typeof ctx?.recordId === "string" ? ctx.recordId.trim() : "";
  return id || null;
}

function unwrapRecord(raw: unknown): SessionRecord | null {
  if (!raw || typeof raw !== "object") return null;
  if ("data" in raw && (raw as { data?: unknown }).data && typeof (raw as { data?: unknown }).data === "object") {
    return (raw as { data: SessionRecord }).data;
  }
  return raw as SessionRecord;
}

const { h, mount, useState, useEffect, useMemo } = sm.ui;

function SessionSummaryWidget() {
  const [sessionId, setSessionId] = useState<string | null>(() => readRecordId());
  const [status, setStatus] = useState<string>("open");
  const [openingCashCents, setOpeningCashCents] = useState(0);
  const [cashSalesCents, setCashSalesCents] = useState(0);
  const [cardSalesCents, setCardSalesCents] = useState(0);
  const [orderCount, setOrderCount] = useState(0);
  const [closingCashInput, setClosingCashInput] = useState("0.00");
  const [journalEntryId, setJournalEntryId] = useState<string | null>(null);
  const [dataSource, setDataSource] = useState<"pos_payment" | "pos_order">("pos_payment");
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    let active = true;
    const currentId = readRecordId();
    setSessionId(currentId);

    async function load() {
      let cashCents = 0;
      let cardCents = 0;
      let count = 0;
      let loadedFromPayments = false;

      let loadedOpeningCents = 0;
      let loadedClosingCents: number | null = null;
      if (currentId) {
        try {
          const rec = unwrapRecord(await sm.data.get("pos_session", currentId));
          if (active && rec) {
            setStatus(String(rec.status ?? "open"));
            loadedOpeningCents = toCents(rec.opening_cash);
            setOpeningCashCents(loadedOpeningCents);
            if (rec.closing_cash !== null && rec.closing_cash !== undefined && String(rec.closing_cash) !== "") {
              loadedClosingCents = toCents(rec.closing_cash);
            }
            if (typeof rec.journal_entry_id === "string" && rec.journal_entry_id.trim()) {
              setJournalEntryId(rec.journal_entry_id.trim());
            }
          }
        } catch {
          // Continue loading aggregate totals even if session record fetch fails
        }
      }

      try {
        const payRes = await sm.aggregate.query("pos_payment", {
          ...(currentId ? { filter: { field: "session_id", op: "eq", value: currentId } } : {}),
          groupBy: [{ field: "payment_type" }],
          metrics: [
            { fn: "sum", field: "amount", alias: "amount_sum" },
            { fn: "count", alias: "payment_count" },
          ],
        });
        const payRows = Array.isArray(payRes?.rows) ? (payRes.rows as AggregateBucket[]) : [];
        if (payRows.length > 0) {
          loadedFromPayments = true;
          for (const r of payRows) {
            const pType = String(r.payment_type ?? r.payment_method ?? "").toLowerCase();
            const sumVal = toCents(r.amount_sum ?? r.total_sum);
            count += Number(r.payment_count ?? r.order_count ?? 0);
            if (pType === "cash") cashCents += sumVal;
            if (pType === "card") cardCents += sumVal;
          }
        }
      } catch {
        loadedFromPayments = false;
      }

      if (!loadedFromPayments) {
        try {
          const orderRes = await sm.aggregate.query("pos_order", {
            filter: currentId
              ? {
                  and: [
                    { field: "session_id", op: "eq", value: currentId },
                    { field: "status", op: "eq", value: "paid" },
                  ],
                }
              : { field: "status", op: "eq", value: "paid" },
            groupBy: [{ field: "payment_method" }],
            metrics: [
              { fn: "sum", field: "total", alias: "total_sum" },
              { fn: "count", alias: "order_count" },
            ],
          });
          const orderRows = Array.isArray(orderRes?.rows)
            ? (orderRes.rows as AggregateBucket[])
            : [];
          for (const r of orderRows) {
            count += Number(r.order_count ?? 0);
            if (r.payment_method === "cash") cashCents += toCents(r.total_sum);
            if (r.payment_method === "card") cardCents += toCents(r.total_sum);
          }
        } catch {
          // Leave default zeros if no aggregate rows exist yet
        }
      }

      if (!active) return;
      setCashSalesCents(cashCents);
      setCardSalesCents(cardCents);
      setOrderCount(count);
      setDataSource(loadedFromPayments ? "pos_payment" : "pos_order");
      const expected = loadedOpeningCents + cashCents;
      setClosingCashInput(
        loadedClosingCents !== null ? formatCents(loadedClosingCents) : formatCents(expected),
      );
    }

    void load();
    return () => {
      active = false;
    };
  }, []);

  const expectedCashCents = useMemo(
    () => openingCashCents + cashSalesCents,
    [openingCashCents, cashSalesCents],
  );

  const closingCashCents = useMemo(() => toCents(closingCashInput), [closingCashInput]);

  const cashDifferenceCents = useMemo(
    () => closingCashCents - expectedCashCents,
    [closingCashCents, expectedCashCents],
  );

  async function handleCloseSession() {
    if (!sessionId || closing || status === "closed") return;
    setClosing(true);
    try {
      const closingCash = formatCents(closingCashCents);
      const result = (await sm.actions.run("pos_session", "close_pos_session", {
        id: sessionId,
        input: { closingCash },
      })) as CloseActionResult | null | undefined;

      let postedJeId = String(
        result?.data?.journal_entry_id ??
          result?.data?.journalEntryId ??
          result?.journal_entry_id ??
          result?.journalEntryId ??
          "",
      ).trim();

      if (!postedJeId) {
        try {
          const refreshed = unwrapRecord(await sm.data.get("pos_session", sessionId));
          if (refreshed?.journal_entry_id) {
            postedJeId = String(refreshed.journal_entry_id).trim();
          }
        } catch {
          // Ignore refresh failure if action already succeeded
        }
      }

      setStatus("closed");
      if (postedJeId) {
        setJournalEntryId(postedJeId);
      }
      void sm.ui.toast("Session closed and posted to accounting", "success");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to close session";
      void sm.ui.toast(msg, "error");
    } finally {
      setClosing(false);
    }
  }

  return (
    <div className="ss-shell">
      <div className="ss-wrap">
        <div className="ss-card">
          <div className="ss-label">{dataSource === "pos_payment" ? "Payments" : "Paid Orders"}</div>
          <div className="ss-val">{orderCount}</div>
        </div>
        <div className="ss-card">
          <div className="ss-label">Opening Cash</div>
          <div className="ss-val">{formatCurrency(openingCashCents)} EGP</div>
        </div>
        <div className="ss-card">
          <div className="ss-label">Cash Sales</div>
          <div className="ss-val">{formatCurrency(cashSalesCents)} EGP</div>
        </div>
        <div className="ss-card">
          <div className="ss-label">Card Sales</div>
          <div className="ss-val">{formatCurrency(cardSalesCents)} EGP</div>
        </div>
        <div className="ss-card">
          <div className="ss-label">Expected Cash</div>
          <div className="ss-val">{formatCurrency(expectedCashCents)} EGP</div>
        </div>
        <div className="ss-card">
          <div className="ss-label">Cash Difference</div>
          <div
            className={
              "ss-val" +
              (cashDifferenceCents > 0
                ? " ss-val-pos"
                : cashDifferenceCents < 0
                  ? " ss-val-neg"
                  : "")
            }
          >
            {cashDifferenceCents > 0 ? "+" : ""}{formatCurrency(cashDifferenceCents)} EGP
          </div>
        </div>
      </div>

      <div className="ss-footer">
        <label className="ss-field">
          <span>Closing Cash (EGP)</span>
          <input
            type="text"
            inputMode="decimal"
            className="ss-input"
            value={closingCashInput}
            disabled={status === "closed" || closing}
            onInput={(e: Event) => setClosingCashInput((e.target as HTMLInputElement).value)}
          />
        </label>

        {journalEntryId ? (
          <span className="ss-posted-badge">
            Posted JE: {journalEntryId}
          </span>
        ) : (
          <button
            type="button"
            className="ss-btn-close"
            disabled={!sessionId || status === "closed" || closing}
            onClick={() => void handleCloseSession()}
          >
            {closing
              ? "Posting..."
              : status === "closed"
                ? "Session Closed"
                : "Close & Post to Accounting"}
          </button>
        )}
      </div>

      <div className="ss-source-note">
        Breakdown source: {dataSource === "pos_payment" ? "pos_payment" : "pos_order (fallback)"}
      </div>
    </div>
  );
}

const root = document.getElementById("session-summary-root");
if (root) {
  mount(SessionSummaryWidget, root);
}
`.trim();
