export const posRegisterCss = `
* { box-sizing: border-box; }
.pos-app {
  display: grid;
  grid-template-columns: 1fr 390px;
  gap: 1rem;
  min-height: 100vh;
  padding: 1rem;
  background: var(--sm-bg, #f8fafc);
  color: var(--sm-fg, #0f172a);
  font-family: system-ui, -apple-system, sans-serif;
}
.pos-panel {
  background: var(--sm-card, #ffffff);
  border: 1px solid var(--sm-border, #e2e8f0);
  border-radius: 0.75rem;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.pos-toolbar {
  display: flex;
  gap: 0.75rem;
  align-items: center;
  padding: 0.875rem 1rem;
  border-bottom: 1px solid var(--sm-border, #e2e8f0);
}
.pos-search {
  flex: 1;
  padding: 0.5rem 0.75rem;
  border: 1px solid var(--sm-border, #cbd5e1);
  border-radius: 0.5rem;
  font-size: 0.9rem;
  background: var(--sm-bg, #fff);
  color: inherit;
}
.pos-badge {
  font-size: 0.75rem;
  font-weight: 600;
  padding: 0.25rem 0.625rem;
  border-radius: 9999px;
  background: #10b981;
  color: #ffffff;
}
.pos-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
  gap: 0.75rem;
  padding: 1rem;
  overflow-y: auto;
  flex: 1;
}
.pos-card {
  text-align: start;
  border: 1px solid var(--sm-border, #e2e8f0);
  border-radius: 0.625rem;
  padding: 0.875rem;
  background: var(--sm-card, #fff);
  color: inherit;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}
.pos-card:hover {
  border-color: #0ea5e9;
  box-shadow: 0 2px 6px rgba(14, 165, 233, 0.12);
}
.pos-card-title { font-weight: 600; font-size: 0.9rem; }
.pos-card-meta { font-size: 0.75rem; color: var(--sm-muted-fg, #64748b); }
.pos-card-price { font-weight: 700; color: #0284c7; margin-top: auto; }
.pos-cart-header {
  padding: 0.875rem 1rem;
  border-bottom: 1px solid var(--sm-border, #e2e8f0);
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}
.pos-select {
  width: 100%;
  padding: 0.45rem 0.625rem;
  border: 1px solid var(--sm-border, #cbd5e1);
  border-radius: 0.5rem;
  background: var(--sm-bg, #fff);
  color: inherit;
}
.pos-cart-items {
  flex: 1;
  overflow-y: auto;
  padding: 0.75rem 1rem;
  display: flex;
  flex-direction: column;
  gap: 0.625rem;
}
.pos-cart-row {
  border: 1px solid var(--sm-border, #e2e8f0);
  border-radius: 0.5rem;
  padding: 0.625rem;
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}
.pos-cart-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.875rem;
  font-weight: 600;
}
.pos-cart-controls {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  font-size: 0.8rem;
}
.pos-qty-btn {
  width: 1.75rem;
  height: 1.75rem;
  border: 1px solid var(--sm-border, #cbd5e1);
  border-radius: 0.375rem;
  background: var(--sm-bg, #f8fafc);
  cursor: pointer;
  font-weight: 700;
}
.pos-disc-input {
  width: 4.5rem;
  padding: 0.2rem 0.35rem;
  border: 1px solid var(--sm-border, #cbd5e1);
  border-radius: 0.375rem;
  font-size: 0.78rem;
}
.pos-totals {
  padding: 0.875rem 1rem;
  border-top: 1px solid var(--sm-border, #e2e8f0);
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  font-size: 0.875rem;
}
.pos-total-row { display: flex; justify-content: space-between; }
.pos-grand { font-size: 1.15rem; font-weight: 700; margin-top: 0.25rem; }
.pos-btn-primary {
  margin-top: 0.625rem;
  width: 100%;
  padding: 0.75rem;
  border: none;
  border-radius: 0.5rem;
  background: #0284c7;
  color: #ffffff;
  font-weight: 700;
  cursor: pointer;
}
.pos-btn-primary:disabled { opacity: 0.5; cursor: not-allowed; }
.pos-btn-secondary {
  padding: 0.5rem 0.875rem;
  border: 1px solid var(--sm-border, #cbd5e1);
  border-radius: 0.5rem;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-weight: 600;
}
.pos-modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.55);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
  z-index: 50;
}
.pos-modal {
  width: 100%;
  max-width: 440px;
  background: var(--sm-card, #ffffff);
  color: inherit;
  border-radius: 0.75rem;
  padding: 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 0.875rem;
}
.pos-method-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.625rem;
}
.pos-method-btn {
  padding: 0.625rem;
  border: 1px solid var(--sm-border, #cbd5e1);
  border-radius: 0.5rem;
  background: transparent;
  color: inherit;
  font-weight: 600;
  cursor: pointer;
}
.pos-method-btn.active {
  border-color: #0284c7;
  background: rgba(2, 132, 199, 0.1);
  color: #0284c7;
}
.pos-receipt-preview {
  max-height: 360px;
  overflow-y: auto;
  border: 1px solid var(--sm-border, #e2e8f0);
  border-radius: 0.5rem;
  padding: 0.875rem;
  background: #ffffff;
  color: #111827;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  font-size: 0.85rem;
}
.pos-receipt-header {
  text-align: center;
  border-bottom: 1px dashed #cbd5e1;
  padding-bottom: 0.5rem;
}
.pos-receipt-meta {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
  font-size: 0.78rem;
  color: #475569;
  border-bottom: 1px dashed #cbd5e1;
  padding-bottom: 0.5rem;
}
.pos-receipt-lines {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  border-bottom: 1px dashed #cbd5e1;
  padding-bottom: 0.5rem;
}
.pos-receipt-line {
  display: flex;
  justify-content: space-between;
  gap: 0.5rem;
}
.pos-receipt-line-meta {
  font-size: 0.75rem;
  color: #64748b;
}
.pos-receipt-totals {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}
.pos-receipt-status {
  font-size: 0.75rem;
  color: #64748b;
  text-align: center;
}
.pos-empty {
  grid-column: 1 / -1;
  text-align: center;
  padding: 2rem;
  color: var(--sm-muted-fg, #64748b);
  border: 1px dashed var(--sm-border, #cbd5e1);
  border-radius: 0.625rem;
}
`.trim();

export const posRegisterHtml = `<div id="pos-root"></div>`;

export const posRegisterTsx = `
interface ProductRow {
  id: string;
  sku?: string;
  name?: string;
  barcode?: string | null;
  unit_price?: string | number;
  available_in_pos?: boolean;
}

interface CustomerRow {
  id: string;
  full_name?: string;
}

interface CartItem {
  productId: string;
  name: string;
  sku: string;
  unitPriceCents: number;
  quantity: number;
  discountPct: number;
}

interface ReceiptLineSnapshot {
  productId: string;
  name: string;
  quantity: number;
  unitPriceCents: number;
  discountPct: number;
  lineTotalCents: number;
}

interface ReceiptSnapshot {
  orderId: string;
  orderNumber: string;
  paymentMethod: "cash" | "card";
  customerName: string;
  lines: ReceiptLineSnapshot[];
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
  createdAt: string;
}

interface CreateOrderEnvelope {
  id?: string;
  order_number?: string;
  data?: {
    id?: string;
    order_number?: string;
  };
}

function toCents(value: string | number | undefined | null): number {
  const raw = String(value ?? "0").trim();
  const match = /^(-?)(\\d+)(?:\\.(\\d{1,2}))?/.exec(raw);
  if (!match) return 0;
  const sign = match[1] === "-" ? -1 : 1;
  const whole = Number(match[2] ?? "0");
  const frac = (match[3] ?? "").padEnd(2, "0");
  return sign * (whole * 100 + Number(frac));
}

function formatCents(cents: number): string {
  const neg = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, "0");
  return (neg ? "-" : "") + whole + "." + frac;
}

const { h, Fragment, mount, useState, useEffect, useMemo } = sm.ui;

function PosRegisterApp() {
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [query, setQuery] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [payModalOpen, setPayModalOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "card">("cash");
  const [tenderedInput, setTenderedInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [receiptData, setReceiptData] = useState<ReceiptSnapshot | null>(null);
  const [receiptReady, setReceiptReady] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [prodRes, custRes] = await Promise.all([
          sm.data.list("sales.product", { limit: 100 }),
          sm.data.list("contacts.contact", { limit: 100 }),
        ]);
        if (!active) return;
        const prodRows = Array.isArray(prodRes?.data) ? (prodRes.data as ProductRow[]) : [];
        const custRows = Array.isArray(custRes?.data) ? (custRes.data as CustomerRow[]) : [];
        setProducts(prodRows.filter((p) => p.available_in_pos !== false));
        setCustomers(custRows);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to load catalog";
        void sm.ui.toast(msg, "error");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  const filteredProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p) => {
      const name = String(p.name ?? "").toLowerCase();
      const sku = String(p.sku ?? "").toLowerCase();
      const barcode = String(p.barcode ?? "").toLowerCase();
      return name.includes(q) || sku.includes(q) || barcode.includes(q);
    });
  }, [products, query]);

  const totals = useMemo(() => {
    let grossCents = 0;
    let discountCents = 0;
    for (const item of cart) {
      const lineGross = item.unitPriceCents * item.quantity;
      const pctBasis = Math.max(0, Math.min(100, Math.round(item.discountPct)));
      const lineDisc = Math.round((lineGross * pctBasis) / 100);
      grossCents += lineGross;
      discountCents += lineDisc;
    }
    const netCents = grossCents - discountCents;
    const taxCents = Math.round((netCents * 14) / 100);
    const totalCents = netCents + taxCents;
    return { grossCents, discountCents, netCents, taxCents, totalCents };
  }, [cart]);

  function addToCart(product: ProductRow) {
    setCart((prev) => {
      const existing = prev.find((i) => i.productId === product.id);
      if (existing) {
        return prev.map((i) =>
          i.productId === product.id ? { ...i, quantity: i.quantity + 1 } : i,
        );
      }
      return [
        ...prev,
        {
          productId: product.id,
          name: String(product.name ?? product.sku ?? "Item"),
          sku: String(product.sku ?? ""),
          unitPriceCents: toCents(product.unit_price),
          quantity: 1,
          discountPct: 0,
        },
      ];
    });
  }

  function updateQty(productId: string, delta: number) {
    setCart((prev) =>
      prev
        .map((item) =>
          item.productId === productId ? { ...item, quantity: item.quantity + delta } : item,
        )
        .filter((item) => item.quantity > 0),
    );
  }

  function updateDiscount(productId: string, rawVal: string) {
    const parsed = Number(rawVal);
    const safePct = Number.isFinite(parsed) ? Math.max(0, Math.min(100, Math.round(parsed))) : 0;
    setCart((prev) =>
      prev.map((item) =>
        item.productId === productId ? { ...item, discountPct: safePct } : item,
      ),
    );
  }

  function openPayment() {
    if (cart.length === 0) return;
    setTenderedInput(formatCents(totals.totalCents));
    setPayModalOpen(true);
  }

  async function completeSale() {
    if (cart.length === 0 || submitting) return;
    const tenderedCents =
      paymentMethod === "card" ? totals.totalCents : toCents(tenderedInput);
    if (paymentMethod === "cash" && tenderedCents < totals.totalCents) {
      void sm.ui.toast("Tendered cash is less than the total due", "error");
      return;
    }
    const changeCents = Math.max(0, tenderedCents - totals.totalCents);
    setSubmitting(true);
    try {
      const orderPayload: Record<string, unknown> = {
        status: "paid",
        payment_method: paymentMethod,
        subtotal: formatCents(totals.grossCents),
        discount_amount: formatCents(totals.discountCents),
        tax_amount: formatCents(totals.taxCents),
        total: formatCents(totals.totalCents),
        amount_tendered: formatCents(tenderedCents),
        change_due: formatCents(changeCents),
      };
      if (customerId) {
        orderPayload.customer_id = customerId;
      }

      const created = await sm.data.create("pos_order", orderPayload);
      const createdEnv = created as CreateOrderEnvelope | null | undefined;
      const orderId = String(createdEnv?.data?.id ?? createdEnv?.id ?? "").trim();
      if (!orderId) {
        throw new Error("Order creation did not return an order ID");
      }
      const orderNumber = String(
        createdEnv?.data?.order_number ?? createdEnv?.order_number ?? orderId,
      );

      const snapshotLines: ReceiptLineSnapshot[] = [];
      for (const item of cart) {
        await sm.data.create("pos_order_line", {
          order_id: orderId,
          product_id: item.productId,
          description: item.name,
          quantity: item.quantity,
          unit_price: formatCents(item.unitPriceCents),
          discount_pct: String(item.discountPct),
        });
        const lineGross = item.unitPriceCents * item.quantity;
        const pctBasis = Math.max(0, Math.min(100, Math.round(item.discountPct)));
        const lineDisc = Math.round((lineGross * pctBasis) / 100);
        snapshotLines.push({
          productId: item.productId,
          name: item.name,
          quantity: item.quantity,
          unitPriceCents: item.unitPriceCents,
          discountPct: pctBasis,
          lineTotalCents: lineGross - lineDisc,
        });
      }

      const matchedCustomer = customerId
        ? customers.find((c) => c.id === customerId)
        : undefined;
      const customerName = matchedCustomer
        ? String(matchedCustomer.full_name ?? matchedCustomer.id)
        : "Walk-in Customer";

      let templateRendered = false;
      try {
        const rendered = await sm.print.render("pos_receipt", orderId, { model: "pos_order" });
        templateRendered = Boolean(rendered && typeof rendered.html === "string");
      } catch {
        templateRendered = false;
      }

      setReceiptReady(templateRendered);
      setReceiptData({
        orderId,
        orderNumber,
        paymentMethod,
        customerName,
        lines: snapshotLines,
        subtotalCents: totals.grossCents,
        discountCents: totals.discountCents,
        taxCents: totals.taxCents,
        totalCents: totals.totalCents,
        createdAt: new Date().toLocaleString(),
      });

      setCart([]);
      setPayModalOpen(false);
      void sm.ui.toast("Sale completed successfully", "success");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Checkout failed";
      void sm.ui.toast(msg, "error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Fragment>
      <div className="pos-app">
        <section className="pos-panel">
          <div className="pos-toolbar">
            <input
              className="pos-search"
              type="search"
              placeholder="Search products by name, SKU, or barcode..."
              value={query}
              onInput={(e: Event) => setQuery((e.target as HTMLInputElement).value)}
            />
            <span className="pos-badge">{filteredProducts.length} items</span>
          </div>
          <div className="pos-grid">
            {loading ? (
              <div className="pos-empty">Loading products...</div>
            ) : filteredProducts.length === 0 ? (
              <div className="pos-empty">No POS products found.</div>
            ) : (
              filteredProducts.map((product) => (
                <button
                  key={product.id}
                  type="button"
                  className="pos-card"
                  onClick={() => addToCart(product)}
                >
                  <div className="pos-card-title">{product.name ?? product.sku ?? "Product"}</div>
                  <div className="pos-card-meta">
                    {product.sku ?? ""}{product.barcode ? " • " + product.barcode : ""}
                  </div>
                  <div className="pos-card-price">{formatCents(toCents(product.unit_price))} EGP</div>
                </button>
              ))
            )}
          </div>
        </section>

        <aside className="pos-panel">
          <div className="pos-cart-header">
            <strong>Current Cart</strong>
            <select
              className="pos-select"
              value={customerId}
              onChange={(e: Event) => setCustomerId((e.target as HTMLSelectElement).value)}
            >
              <option value="">Walk-in Customer</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>{c.full_name ?? c.id}</option>
              ))}
            </select>
          </div>
          <div className="pos-cart-items">
            {cart.length === 0 ? (
              <div className="pos-empty">Tap a product to start an order.</div>
            ) : (
              cart.map((item) => (
                <div key={item.productId} className="pos-cart-row">
                  <div className="pos-cart-top">
                    <span>{item.name}</span>
                    <span>{formatCents(item.unitPriceCents * item.quantity)} EGP</span>
                  </div>
                  <div className="pos-cart-controls">
                    <button type="button" className="pos-qty-btn" onClick={() => updateQty(item.productId, -1)}>-</button>
                    <span>{item.quantity}</span>
                    <button type="button" className="pos-qty-btn" onClick={() => updateQty(item.productId, 1)}>+</button>
                    <span>Disc %</span>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      className="pos-disc-input"
                      value={String(item.discountPct)}
                      onInput={(e: Event) => updateDiscount(item.productId, (e.target as HTMLInputElement).value)}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
          <div className="pos-totals">
            <div className="pos-total-row">
              <span>Subtotal</span>
              <span>{formatCents(totals.grossCents)} EGP</span>
            </div>
            <div className="pos-total-row">
              <span>Discount</span>
              <span>-{formatCents(totals.discountCents)} EGP</span>
            </div>
            <div className="pos-total-row">
              <span>VAT (14%)</span>
              <span>{formatCents(totals.taxCents)} EGP</span>
            </div>
            <div className="pos-total-row pos-grand">
              <span>Total</span>
              <span>{formatCents(totals.totalCents)} EGP</span>
            </div>
            <button
              type="button"
              className="pos-btn-primary"
              disabled={cart.length === 0}
              onClick={openPayment}
            >
              Charge {formatCents(totals.totalCents)} EGP
            </button>
          </div>
        </aside>
      </div>

      {payModalOpen ? (
        <div className="pos-modal-backdrop">
          <div className="pos-modal">
            <strong>Complete Payment</strong>
            <div className="pos-method-grid">
              <button
                type="button"
                className={"pos-method-btn" + (paymentMethod === "cash" ? " active" : "")}
                onClick={() => setPaymentMethod("cash")}
              >
                Cash
              </button>
              <button
                type="button"
                className={"pos-method-btn" + (paymentMethod === "card" ? " active" : "")}
                onClick={() => setPaymentMethod("card")}
              >
                Card
              </button>
            </div>
            {paymentMethod === "cash" ? (
              <label>
                Amount Tendered (EGP)
                <input
                  type="text"
                  className="pos-search"
                  value={tenderedInput}
                  onInput={(e: Event) => setTenderedInput((e.target as HTMLInputElement).value)}
                />
              </label>
            ) : null}
            <div className="pos-total-row pos-grand">
              <span>Due</span>
              <span>{formatCents(totals.totalCents)} EGP</span>
            </div>
            <div className="pos-method-grid">
              <button
                type="button"
                className="pos-btn-secondary"
                onClick={() => setPayModalOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="pos-btn-primary"
                disabled={submitting}
                onClick={() => void completeSale()}
              >
                {submitting ? "Processing..." : "Confirm Payment"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {receiptData ? (
        <div className="pos-modal-backdrop">
          <div className="pos-modal">
            <strong>Receipt Preview</strong>
            <div className="pos-receipt-preview">
              <div className="pos-receipt-header">
                <strong>Order {receiptData.orderNumber}</strong>
              </div>
              <div className="pos-receipt-meta">
                <div>Customer: {receiptData.customerName}</div>
                <div>Payment: {receiptData.paymentMethod === "card" ? "Card" : "Cash"}</div>
                <div>Date: {receiptData.createdAt}</div>
              </div>
              <div className="pos-receipt-lines">
                {receiptData.lines.map((line) => (
                  <div key={line.productId} className="pos-receipt-line">
                    <div>
                      <div>{line.name}</div>
                      <div className="pos-receipt-line-meta">
                        {line.quantity} x {formatCents(line.unitPriceCents)} EGP
                        {line.discountPct > 0 ? " (-" + line.discountPct + "%)" : ""}
                      </div>
                    </div>
                    <span>{formatCents(line.lineTotalCents)} EGP</span>
                  </div>
                ))}
              </div>
              <div className="pos-receipt-totals">
                <div className="pos-total-row">
                  <span>Subtotal</span>
                  <span>{formatCents(receiptData.subtotalCents)} EGP</span>
                </div>
                <div className="pos-total-row">
                  <span>Discount</span>
                  <span>-{formatCents(receiptData.discountCents)} EGP</span>
                </div>
                <div className="pos-total-row">
                  <span>VAT (14%)</span>
                  <span>{formatCents(receiptData.taxCents)} EGP</span>
                </div>
                <div className="pos-total-row pos-grand">
                  <span>Total</span>
                  <span>{formatCents(receiptData.totalCents)} EGP</span>
                </div>
              </div>
              {receiptReady ? (
                <div className="pos-receipt-status">Print template verified.</div>
              ) : (
                <div className="pos-receipt-status">Receipt recorded (print preview unavailable).</div>
              )}
            </div>
            <button
              type="button"
              className="pos-btn-primary"
              onClick={() => {
                setReceiptData(null);
                setReceiptReady(false);
              }}
            >
              Done
            </button>
          </div>
        </div>
      ) : null}
    </Fragment>
  );
}

const root = document.getElementById("pos-root");
if (root) {
  mount(PosRegisterApp, root);
}
`.trim();
