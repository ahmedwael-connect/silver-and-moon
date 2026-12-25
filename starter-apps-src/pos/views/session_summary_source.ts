export const sessionSummaryCss = `
.ss-wrap {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.75rem;
  font-family: system-ui, -apple-system, sans-serif;
  color: var(--sm-fg, #0f172a);
}
.ss-card {
  border: 1px solid var(--sm-border, #e2e8f0);
  border-radius: 0.625rem;
  padding: 0.875rem;
  background: var(--sm-card, #ffffff);
}
.ss-label {
  font-size: 0.75rem;
  color: var(--sm-muted-fg, #64748b);
  margin-bottom: 0.25rem;
}
.ss-val {
  font-size: 1.25rem;
  font-weight: 700;
}
`.trim();

export const sessionSummaryHtml = `<div id="session-summary-root"></div>`;

export const sessionSummaryTsx = `
interface AggregateBucket {
  payment_method?: string;
  total_sum?: string | number;
  order_count?: number;
}

const { h, mount, useState, useEffect } = sm.ui;

function SessionSummaryWidget() {
  const [cashTotal, setCashTotal] = useState("0.00");
  const [cardTotal, setCardTotal] = useState("0.00");
  const [orderCount, setOrderCount] = useState(0);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const res = await sm.aggregate.query("pos_order", {
          filter: { field: "status", op: "eq", value: "paid" },
          groupBy: ["payment_method"],
          metrics: [
            { field: "total", op: "sum", as: "total_sum" },
            { field: "id", op: "count", as: "order_count" },
          ],
        });
        if (!active) return;
        const rows = Array.isArray(res?.rows) ? (res.rows as AggregateBucket[]) : [];
        let cash = "0.00";
        let card = "0.00";
        let count = 0;
        for (const r of rows) {
          count += Number(r.order_count ?? 0);
          if (r.payment_method === "cash") cash = String(r.total_sum ?? "0.00");
          if (r.payment_method === "card") card = String(r.total_sum ?? "0.00");
        }
        setCashTotal(cash);
        setCardTotal(card);
        setOrderCount(count);
      } catch {
        // Leave default zeros if no aggregate rows exist yet
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="ss-wrap">
      <div className="ss-card">
        <div className="ss-label">Paid Orders</div>
        <div className="ss-val">{orderCount}</div>
      </div>
      <div className="ss-card">
        <div className="ss-label">Cash Sales</div>
        <div className="ss-val">{cashTotal} EGP</div>
      </div>
      <div className="ss-card">
        <div className="ss-label">Card Sales</div>
        <div className="ss-val">{cardTotal} EGP</div>
      </div>
    </div>
  );
}

const root = document.getElementById("session-summary-root");
if (root) {
  mount(SessionSummaryWidget, root);
}
`.trim();
