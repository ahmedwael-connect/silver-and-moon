export type CustomViewTemplateId = "pos_terminal" | "kiosk_lookup" | "blank_canvas";

export interface CustomViewTemplate {
  id: CustomViewTemplateId;
  defaultApiName: string;
  defaultIcon: string;
  fullScreen: boolean;
  sourceHtml: string;
  sourceCss: string;
  sourceTs: string;
}

/**
 * Ambient TypeScript declarations injected into Monaco when editing
 * Custom View TypeScript code so authors get full autocomplete and
 * type-checking for the sandboxed `window.sm` RPC bridge.
 */
export const CUSTOM_VIEW_SM_DTS = `
interface SmContext {
  readonly companyCode: string;
  readonly companyId: string | null;
  readonly appApiName: string;
  readonly viewName: string;
  readonly locale: string;
  readonly dir: "ltr" | "rtl";
  readonly theme: "light" | "dark";
}

interface SmListOptions {
  limit?: number;
  offset?: number;
  sort?: string;
  q?: string;
  filter?: Record<string, unknown>;
  fields?: string[];
}

interface SmListResult<T = Record<string, unknown>> {
  data: T[];
  page: {
    limit: number;
    offset: number;
    hasMore: boolean;
    total?: number;
  };
}

interface SmUpdateOptions {
  ifMatch?: string;
}

interface SmActionOptions {
  id?: string;
  input?: Record<string, unknown>;
}

type SmToastVariant = "info" | "success" | "warning" | "error";

interface SmBridge {
  readonly context: SmContext;
  readonly data: {
    list<T = Record<string, unknown>>(
      model: string,
      options?: SmListOptions,
    ): Promise<SmListResult<T>>;
    get<T = Record<string, unknown>>(model: string, id: string): Promise<T>;
    create<T = Record<string, unknown>>(
      model: string,
      payload: Record<string, unknown>,
    ): Promise<T>;
    update<T = Record<string, unknown>>(
      model: string,
      id: string,
      payload: Record<string, unknown>,
      options?: SmUpdateOptions,
    ): Promise<T>;
    delete(model: string, id: string): Promise<{ deleted: boolean }>;
  };
  readonly actions: {
    run<T = unknown>(
      model: string,
      actionName: string,
      options?: SmActionOptions,
    ): Promise<T>;
  };
  readonly ui: {
    toast(message: string, variant?: SmToastVariant): Promise<{ shown: boolean }>;
    navigate(to: string): Promise<{ navigated: boolean; to: string }>;
  };
}

declare global {
  interface Window {
    sm: SmBridge;
  }
  const sm: SmBridge;
}

export {};
`.trim();

export const CUSTOM_VIEW_TEMPLATES: readonly CustomViewTemplate[] = [
  {
    id: "pos_terminal",
    defaultApiName: "pos_terminal",
    defaultIcon: "shopping-cart",
    fullScreen: true,
    sourceHtml: `<div class="pos-shell">
  <section class="pos-catalog">
    <header class="pos-header">
      <h1>POS Terminal</h1>
      <input id="pos-search" type="search" placeholder="Search products..." autocomplete="off" />
    </header>
    <div id="pos-products" class="pos-grid"></div>
  </section>
  <aside class="pos-cart">
    <header class="pos-cart-header">
      <h2>Cart</h2>
      <button id="pos-clear" type="button" class="pos-btn-ghost">Clear</button>
    </header>
    <ul id="pos-cart-items" class="pos-cart-list"></ul>
    <footer class="pos-totals">
      <div class="pos-row"><span>Subtotal</span><strong id="pos-subtotal">0.00</strong></div>
      <div class="pos-row"><span>Tax (10%)</span><strong id="pos-tax">0.00</strong></div>
      <div class="pos-row pos-grand"><span>Total</span><strong id="pos-total">0.00</strong></div>
      <button id="pos-checkout" type="button" class="pos-btn-primary">Checkout</button>
    </footer>
  </aside>
</div>`,
    sourceCss: `.pos-shell {
  display: grid;
  grid-template-columns: 1fr 340px;
  min-height: 100vh;
  gap: 1rem;
  padding: 1rem;
}
@media (max-width: 820px) {
  .pos-shell { grid-template-columns: 1fr; }
}
.pos-catalog, .pos-cart {
  background: var(--sm-card);
  border: 1px solid var(--sm-border);
  border-radius: 0.75rem;
  padding: 1rem;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
.pos-header, .pos-cart-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}
.pos-header h1, .pos-cart-header h2 { margin: 0; font-size: 1.125rem; }
#pos-search {
  flex: 1;
  max-width: 280px;
  padding: 0.5rem 0.75rem;
  border-radius: 0.5rem;
  border: 1px solid var(--sm-border);
  background: var(--sm-bg);
  color: var(--sm-fg);
}
.pos-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 0.75rem;
}
.pos-product {
  border: 1px solid var(--sm-border);
  border-radius: 0.5rem;
  padding: 0.75rem;
  background: var(--sm-bg);
  color: var(--sm-fg);
  cursor: pointer;
  text-align: start;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}
.pos-product:hover { border-color: var(--sm-primary); }
.pos-cart-list {
  list-style: none;
  margin: 0;
  padding: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}
.pos-cart-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.5rem;
  border: 1px solid var(--sm-border);
  border-radius: 0.5rem;
}
.pos-qty { display: flex; align-items: center; gap: 0.35rem; }
.pos-qty button {
  width: 26px;
  height: 26px;
  border-radius: 0.375rem;
  border: 1px solid var(--sm-border);
  background: var(--sm-bg);
  color: var(--sm-fg);
  cursor: pointer;
}
.pos-totals { border-top: 1px solid var(--sm-border); padding-top: 0.75rem; display: grid; gap: 0.4rem; }
.pos-row { display: flex; justify-content: space-between; font-size: 0.875rem; }
.pos-grand { font-size: 1.05rem; padding-top: 0.25rem; }
.pos-btn-primary {
  margin-top: 0.5rem;
  padding: 0.7rem 1rem;
  border: none;
  border-radius: 0.5rem;
  background: var(--sm-primary);
  color: var(--sm-primary-fg);
  font-weight: 600;
  cursor: pointer;
}
.pos-btn-ghost {
  padding: 0.3rem 0.6rem;
  border: 1px solid var(--sm-border);
  border-radius: 0.375rem;
  background: transparent;
  color: var(--sm-fg);
  cursor: pointer;
}`,
    sourceTs: `interface Product {
  id: string;
  name: string;
  price: number;
}

interface CartLine {
  product: Product;
  qty: number;
}

const TAX_RATE = 0.1;
const MODEL_PRODUCTS = "product";
const MODEL_ORDERS = "order";

let products: Product[] = [
  { id: "demo_1", name: "Espresso", price: 3.5 },
  { id: "demo_2", name: "Cappuccino", price: 4.5 },
  { id: "demo_3", name: "Croissant", price: 3.0 },
  { id: "demo_4", name: "Orange Juice", price: 4.0 },
];
const cart = new Map<string, CartLine>();

const searchEl = document.getElementById("pos-search") as HTMLInputElement | null;
const productsEl = document.getElementById("pos-products");
const cartEl = document.getElementById("pos-cart-items");
const subtotalEl = document.getElementById("pos-subtotal");
const taxEl = document.getElementById("pos-tax");
const totalEl = document.getElementById("pos-total");
const clearBtn = document.getElementById("pos-clear");
const checkoutBtn = document.getElementById("pos-checkout");

function formatMoney(n: number): string {
  return n.toFixed(2);
}

function renderProducts(filterText: string): void {
  if (!productsEl) return;
  const q = filterText.trim().toLowerCase();
  const visible = q ? products.filter((p) => p.name.toLowerCase().includes(q)) : products;
  productsEl.innerHTML = "";
  for (const item of visible) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pos-product";
    btn.innerHTML = "<strong>" + item.name + "</strong><span>$" + formatMoney(item.price) + "</span>";
    btn.addEventListener("click", () => addToCart(item));
    productsEl.appendChild(btn);
  }
}

function addToCart(product: Product): void {
  const existing = cart.get(product.id);
  cart.set(product.id, { product, qty: existing ? existing.qty + 1 : 1 });
  renderCart();
}

function updateQty(productId: string, delta: number): void {
  const line = cart.get(productId);
  if (!line) return;
  const nextQty = line.qty + delta;
  if (nextQty <= 0) cart.delete(productId);
  else cart.set(productId, { product: line.product, qty: nextQty });
  renderCart();
}

function computeTotals(): { subtotal: number; tax: number; total: number } {
  let subtotal = 0;
  for (const line of cart.values()) subtotal += line.product.price * line.qty;
  const tax = subtotal * TAX_RATE;
  return { subtotal, tax, total: subtotal + tax };
}

function renderCart(): void {
  if (!cartEl || !subtotalEl || !taxEl || !totalEl) return;
  cartEl.innerHTML = "";
  for (const line of cart.values()) {
    const li = document.createElement("li");
    li.className = "pos-cart-item";
    const info = document.createElement("div");
    info.innerHTML = "<div>" + line.product.name + "</div><small>$" + formatMoney(line.product.price) + "</small>";
    const controls = document.createElement("div");
    controls.className = "pos-qty";
    const minus = document.createElement("button");
    minus.type = "button";
    minus.textContent = "-";
    minus.addEventListener("click", () => updateQty(line.product.id, -1));
    const qty = document.createElement("span");
    qty.textContent = String(line.qty);
    const plus = document.createElement("button");
    plus.type = "button";
    plus.textContent = "+";
    plus.addEventListener("click", () => updateQty(line.product.id, 1));
    controls.append(minus, qty, plus);
    li.append(info, controls);
    cartEl.appendChild(li);
  }
  const totals = computeTotals();
  subtotalEl.textContent = formatMoney(totals.subtotal);
  taxEl.textContent = formatMoney(totals.tax);
  totalEl.textContent = formatMoney(totals.total);
}

async function loadProducts(): Promise<void> {
  try {
    const res = await sm.data.list(MODEL_PRODUCTS, { limit: 50 });
    if (res.data.length > 0) {
      products = res.data.map((row) => ({
        id: String(row.id ?? ""),
        name: String(row.name ?? row.title ?? "Item"),
        price: Number(row.price ?? 0) || 0,
      }));
    }
  } catch (_err) {
    // Keep starter sample catalog when model is not created yet
  }
  renderProducts(searchEl?.value ?? "");
}

async function checkout(): Promise<void> {
  if (cart.size === 0) {
    await sm.ui.toast("Add at least one item before checkout", "warning");
    return;
  }
  const totals = computeTotals();
  await sm.data.create(MODEL_ORDERS, {
    total: Number(totals.total.toFixed(2)),
    tax: Number(totals.tax.toFixed(2)),
    itemCount: Array.from(cart.values()).reduce((sum, l) => sum + l.qty, 0),
  });
  cart.clear();
  renderCart();
  await sm.ui.toast("Order submitted: $" + formatMoney(totals.total), "success");
}

searchEl?.addEventListener("input", () => renderProducts(searchEl.value));
clearBtn?.addEventListener("click", () => {
  cart.clear();
  renderCart();
});
checkoutBtn?.addEventListener("click", () => {
  void checkout();
});

renderProducts("");
renderCart();
void loadProducts();`,
  },
  {
    id: "kiosk_lookup",
    defaultApiName: "kiosk_lookup",
    defaultIcon: "scan-barcode",
    fullScreen: true,
    sourceHtml: `<div class="kiosk-shell">
  <header class="kiosk-header">
    <h1>Product Lookup Kiosk</h1>
    <p>Scan a barcode or search by name</p>
    <div class="kiosk-search-row">
      <input id="kiosk-query" type="search" placeholder="Barcode or keyword..." autocomplete="off" />
      <button id="kiosk-go" type="button">Search</button>
    </div>
  </header>
  <main id="kiosk-results" class="kiosk-grid"></main>
</div>`,
    sourceCss: `.kiosk-shell {
  max-width: 960px;
  margin: 0 auto;
  padding: 2rem 1rem;
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}
.kiosk-header { text-align: center; display: grid; gap: 0.5rem; }
.kiosk-header h1 { margin: 0; font-size: 1.75rem; }
.kiosk-header p { margin: 0; color: var(--sm-muted-fg); }
.kiosk-search-row {
  display: flex;
  gap: 0.5rem;
  max-width: 560px;
  width: 100%;
  margin: 0.5rem auto 0;
}
#kiosk-query {
  flex: 1;
  padding: 0.9rem 1rem;
  font-size: 1.1rem;
  border-radius: 0.75rem;
  border: 1px solid var(--sm-border);
  background: var(--sm-card);
  color: var(--sm-fg);
}
#kiosk-go {
  padding: 0.9rem 1.5rem;
  font-size: 1rem;
  font-weight: 600;
  border-radius: 0.75rem;
  border: none;
  background: var(--sm-primary);
  color: var(--sm-primary-fg);
  cursor: pointer;
}
.kiosk-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 1rem;
}
.kiosk-card {
  background: var(--sm-card);
  border: 1px solid var(--sm-border);
  border-radius: 0.75rem;
  padding: 1rem;
  display: grid;
  gap: 0.35rem;
}`,
    sourceTs: `const MODEL_NAME = "product";
const inputEl = document.getElementById("kiosk-query") as HTMLInputElement | null;
const btnEl = document.getElementById("kiosk-go");
const resultsEl = document.getElementById("kiosk-results");

function renderCards(rows: Record<string, unknown>[]): void {
  if (!resultsEl) return;
  resultsEl.innerHTML = "";
  if (rows.length === 0) {
    const empty = document.createElement("p");
    empty.textContent = "No matching records found.";
    resultsEl.appendChild(empty);
    return;
  }
  for (const row of rows) {
    const card = document.createElement("article");
    card.className = "kiosk-card";
    const title = String(row.name ?? row.title ?? row.id ?? "Record");
    const price = row.price !== undefined ? "$" + Number(row.price).toFixed(2) : "";
    card.innerHTML = "<strong>" + title + "</strong><span>" + price + "</span>";
    resultsEl.appendChild(card);
  }
}

async function runLookup(): Promise<void> {
  const q = inputEl?.value.trim() ?? "";
  try {
    const res = await sm.data.list(MODEL_NAME, q ? { q, limit: 24 } : { limit: 24 });
    renderCards(res.data);
  } catch (_err) {
    await sm.ui.toast("Configure model '" + MODEL_NAME + "' to enable live lookup", "info");
    renderCards([]);
  }
}

btnEl?.addEventListener("click", () => {
  void runLookup();
});
inputEl?.addEventListener("keydown", (event) => {
  if (event.key === "Enter") void runLookup();
});

void runLookup();`,
  },
  {
    id: "blank_canvas",
    defaultApiName: "custom_view",
    defaultIcon: "code",
    fullScreen: false,
    sourceHtml: `<div class="cv-card">
  <h1 id="cv-title">Custom View</h1>
  <p id="cv-meta"></p>
  <button id="cv-ping" type="button">Send Toast</button>
</div>`,
    sourceCss: `.cv-card {
  max-width: 560px;
  margin: 2rem auto;
  padding: 1.5rem;
  border-radius: 0.75rem;
  border: 1px solid var(--sm-border);
  background: var(--sm-card);
  display: grid;
  gap: 0.75rem;
}
.cv-card h1 { margin: 0; font-size: 1.25rem; }
.cv-card p { margin: 0; color: var(--sm-muted-fg); font-size: 0.875rem; }
#cv-ping {
  justify-self: start;
  padding: 0.5rem 1rem;
  border-radius: 0.5rem;
  border: none;
  background: var(--sm-primary);
  color: var(--sm-primary-fg);
  font-weight: 500;
  cursor: pointer;
}`,
    sourceTs: `const metaEl = document.getElementById("cv-meta");
const pingBtn = document.getElementById("cv-ping");

if (metaEl) {
  metaEl.textContent = "App: " + sm.context.appApiName + " · Company: " + sm.context.companyCode;
}

pingBtn?.addEventListener("click", () => {
  void sm.ui.toast("Hello from " + sm.context.viewName, "success");
});`,
  },
];

export function getCustomViewTemplate(id: CustomViewTemplateId): CustomViewTemplate {
  const match = CUSTOM_VIEW_TEMPLATES.find((tpl) => tpl.id === id);
  if (match) return match;
  return (
    CUSTOM_VIEW_TEMPLATES[CUSTOM_VIEW_TEMPLATES.length - 1] ?? {
      id: "blank_canvas",
      defaultApiName: "custom_view",
      defaultIcon: "code",
      fullScreen: false,
      sourceHtml: "",
      sourceCss: "",
      sourceTs: "",
    }
  );
}
