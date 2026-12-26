export const coaTreeCss = `
* { box-sizing: border-box; }
.coa-app {
  display: flex;
  flex-direction: column;
  gap: 0.875rem;
  padding: 1rem;
  min-height: 100%;
  background: var(--sm-bg, #f8fafc);
  color: var(--sm-fg, #0f172a);
  font-family: system-ui, -apple-system, sans-serif;
}
.coa-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}
.coa-title-group {
  display: flex;
  align-items: center;
  gap: 0.625rem;
}
.coa-title {
  margin: 0;
  font-size: 1.15rem;
  font-weight: 700;
}
.coa-count-badge {
  font-size: 0.75rem;
  font-weight: 600;
  padding: 0.2rem 0.55rem;
  border-radius: 9999px;
  border: 1px solid var(--sm-border, #e2e8f0);
  background: var(--sm-card, #ffffff);
  color: var(--sm-muted-fg, #64748b);
}
.coa-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}
.coa-search {
  min-width: 240px;
  padding: 0.45rem 0.75rem;
  border: 1px solid var(--sm-border, #cbd5e1);
  border-radius: 0.5rem;
  font-size: 0.875rem;
  background: var(--sm-card, #ffffff);
  color: inherit;
}
.coa-btn {
  padding: 0.45rem 0.75rem;
  border: 1px solid var(--sm-border, #cbd5e1);
  border-radius: 0.5rem;
  background: var(--sm-card, #ffffff);
  color: inherit;
  font-size: 0.8rem;
  font-weight: 600;
  cursor: pointer;
}
.coa-btn:hover {
  border-color: var(--sm-primary, #0284c7);
}
.coa-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.coa-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
}
.coa-pill {
  padding: 0.3rem 0.7rem;
  border-radius: 9999px;
  border: 1px solid var(--sm-border, #cbd5e1);
  background: var(--sm-card, #ffffff);
  color: var(--sm-muted-fg, #475569);
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
}
.coa-pill.active {
  background: var(--sm-primary, #0284c7);
  border-color: var(--sm-primary, #0284c7);
  color: #ffffff;
}
.coa-error {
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
.coa-summary-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: 0.625rem;
}
.coa-summary-card {
  background: var(--sm-card, #ffffff);
  border: 1px solid var(--sm-border, #e2e8f0);
  border-radius: 0.625rem;
  padding: 0.75rem 0.875rem;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}
.coa-summary-label {
  font-size: 0.72rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--sm-muted-fg, #64748b);
  font-weight: 600;
}
.coa-summary-val {
  font-size: 1rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.coa-panel {
  background: var(--sm-card, #ffffff);
  border: 1px solid var(--sm-border, #e2e8f0);
  border-radius: 0.75rem;
  overflow: hidden;
}
.coa-table-wrap {
  width: 100%;
  overflow-x: auto;
}
.coa-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.85rem;
}
.coa-table th {
  text-align: start;
  padding: 0.65rem 0.75rem;
  font-size: 0.75rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: var(--sm-muted-fg, #64748b);
  border-bottom: 1px solid var(--sm-border, #e2e8f0);
  background: var(--sm-muted, #f1f5f9);
  white-space: nowrap;
}
.coa-table th.coa-num,
.coa-table td.coa-num {
  text-align: end;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.coa-row td {
  padding: 0.55rem 0.75rem;
  border-bottom: 1px solid var(--sm-border, #e2e8f0);
  vertical-align: middle;
}
.coa-row:last-child td {
  border-bottom: none;
}
.coa-row:hover td {
  background: var(--sm-muted, rgba(148, 163, 184, 0.08));
}
.coa-row.is-parent td {
  font-weight: 600;
}
.coa-row.is-deprecated td {
  opacity: 0.6;
}
.coa-name-cell {
  display: flex;
  align-items: center;
  gap: 0.45rem;
}
.coa-toggle {
  width: 1.45rem;
  height: 1.45rem;
  border: 1px solid var(--sm-border, #cbd5e1);
  border-radius: 0.35rem;
  background: var(--sm-bg, #f8fafc);
  color: inherit;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 0.7rem;
  line-height: 1;
  flex-shrink: 0;
}
.coa-toggle-spacer {
  width: 1.45rem;
  height: 1.45rem;
  display: inline-block;
  flex-shrink: 0;
}
.coa-code {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.8rem;
  color: var(--sm-muted-fg, #475569);
  margin-inline-end: 0.25rem;
  white-space: nowrap;
}
.coa-tag {
  font-size: 0.7rem;
  font-weight: 600;
  padding: 0.15rem 0.45rem;
  border-radius: 9999px;
  border: 1px solid transparent;
  white-space: nowrap;
  text-transform: capitalize;
}
.coa-tag-asset { background: rgba(14, 165, 233, 0.12); color: #0369a1; border-color: rgba(14, 165, 233, 0.28); }
.coa-tag-liability { background: rgba(245, 158, 11, 0.14); color: #b45309; border-color: rgba(245, 158, 11, 0.3); }
.coa-tag-equity { background: rgba(139, 92, 246, 0.12); color: #6d28d9; border-color: rgba(139, 92, 246, 0.28); }
.coa-tag-revenue { background: rgba(16, 185, 129, 0.12); color: #047857; border-color: rgba(16, 185, 129, 0.28); }
.coa-tag-expense { background: rgba(239, 68, 68, 0.12); color: #b91c1c; border-color: rgba(239, 68, 68, 0.28); }
.coa-badge-recon {
  font-size: 0.68rem;
  font-weight: 600;
  padding: 0.12rem 0.4rem;
  border-radius: 0.3rem;
  background: rgba(20, 184, 166, 0.12);
  color: #0f766e;
  margin-inline-start: 0.3rem;
}
.coa-badge-dep {
  font-size: 0.68rem;
  font-weight: 600;
  padding: 0.12rem 0.4rem;
  border-radius: 0.3rem;
  background: rgba(100, 116, 139, 0.15);
  color: var(--sm-muted-fg, #475569);
  margin-inline-start: 0.3rem;
}
.coa-bal-neg {
  color: #b91c1c;
}
.coa-bal-pos {
  color: inherit;
}
.coa-empty {
  text-align: center;
  padding: 2.25rem 1rem;
  color: var(--sm-muted-fg, #64748b);
  font-size: 0.9rem;
}
`.trim();

export const coaTreeHtml = `<div id="coa-tree-root"></div>`;

export const coaTreeTsx = `
type AccountTypeFilter = "all" | "asset" | "liability" | "equity" | "revenue" | "expense";

interface GlAccountRow {
  id: string;
  code?: string;
  name?: string;
  account_type?: string;
  account_subtype?: string | null;
  parent_account_id?: string | { id?: string } | null;
  reconcilable?: boolean;
  deprecated?: boolean;
  is_active?: boolean;
}

interface AggregateRow {
  account_id?: string | number | boolean | null;
  total_debit?: string | number | boolean | null;
  total_credit?: string | number | boolean | null;
}

interface AggregateEnvelope {
  rows?: AggregateRow[];
  totalGroups?: number;
}

interface AccountTotals {
  debitCents: number;
  creditCents: number;
}

interface TreeNode {
  account: GlAccountRow;
  parentId: string | null;
  children: TreeNode[];
  ownDebitCents: number;
  ownCreditCents: number;
  rolledDebitCents: number;
  rolledCreditCents: number;
  rolledBalanceCents: number;
}

interface VisibleRow {
  node: TreeNode;
  depth: number;
  hasChildren: boolean;
  isExpanded: boolean;
}

const ACCOUNT_FILTERS: readonly AccountTypeFilter[] = [
  "all",
  "asset",
  "liability",
  "equity",
  "revenue",
  "expense",
];

function toCents(value: string | number | boolean | undefined | null): number {
  if (typeof value === "boolean" || value === null || value === undefined) return 0;
  const raw = String(value).trim();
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

function extractRelationId(value: string | { id?: string } | null | undefined): string | null {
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

function normalizeType(raw: string | undefined): string {
  return String(raw ?? "").trim().toLowerCase();
}

function computeNormalBalanceCents(accountType: string, debitCents: number, creditCents: number): number {
  const t = normalizeType(accountType);
  if (t === "liability" || t === "equity" || t === "revenue") {
    return creditCents - debitCents;
  }
  return debitCents - creditCents;
}

function compareAccounts(a: GlAccountRow, b: GlAccountRow): number {
  const codeA = String(a.code ?? "");
  const codeB = String(b.code ?? "");
  if (codeA !== codeB) return codeA.localeCompare(codeB);
  return String(a.name ?? "").localeCompare(String(b.name ?? ""));
}

const { h, Fragment, mount, useState, useEffect, useMemo } = sm.ui;

function CoaTreeApp() {
  const [accounts, setAccounts] = useState<GlAccountRow[]>([]);
  const [balancesByAccount, setBalancesByAccount] = useState<Record<string, AccountTotals>>({});
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<AccountTypeFilter>("all");
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [aggregateUnavailable, setAggregateUnavailable] = useState(false);

  async function loadData() {
    setLoading(true);
    setErrorMsg(null);
    try {
      const accRes = await sm.data.list("gl_account", { limit: 200, sort: "code" });
      const accRows = Array.isArray(accRes?.data) ? (accRes.data as GlAccountRow[]) : [];
      accRows.sort(compareAccounts);
      setAccounts(accRows);

      const defaultExpanded: Record<string, boolean> = {};
      for (const acc of accRows) {
        if (!extractRelationId(acc.parent_account_id)) {
          defaultExpanded[acc.id] = true;
        }
      }
      setExpandedIds((prev) => (Object.keys(prev).length > 0 ? prev : defaultExpanded));

      try {
        const aggRaw = await sm.aggregate.query("journal_line", {
          groupBy: [{ field: "account_id" }],
          metrics: [
            { fn: "sum", field: "debit", alias: "total_debit" },
            { fn: "sum", field: "credit", alias: "total_credit" },
          ],
          limit: 200,
        });
        const aggEnv = aggRaw as AggregateEnvelope | null | undefined;
        const aggRows = Array.isArray(aggEnv?.rows) ? aggEnv.rows : [];
        const map: Record<string, AccountTotals> = {};
        for (const row of aggRows) {
          const accId = row.account_id !== null && row.account_id !== undefined ? String(row.account_id).trim() : "";
          if (!accId) continue;
          const prev = map[accId] ?? { debitCents: 0, creditCents: 0 };
          map[accId] = {
            debitCents: prev.debitCents + toCents(row.total_debit),
            creditCents: prev.creditCents + toCents(row.total_credit),
          };
        }
        setBalancesByAccount(map);
        setAggregateUnavailable(false);
      } catch {
        setBalancesByAccount({});
        setAggregateUnavailable(true);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to load chart of accounts";
      setErrorMsg(msg);
      void sm.ui.toast(msg, "error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadData();
  }, []);

  const typeCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: accounts.length,
      asset: 0,
      liability: 0,
      equity: 0,
      revenue: 0,
      expense: 0,
    };
    for (const acc of accounts) {
      const t = normalizeType(acc.account_type);
      if (t in counts) {
        counts[t] = (counts[t] ?? 0) + 1;
      }
    }
    return counts;
  }, [accounts]);

  const treeData = useMemo(() => {
    const nodeMap: Record<string, TreeNode> = {};
    for (const acc of accounts) {
      const totals = balancesByAccount[acc.id] ?? { debitCents: 0, creditCents: 0 };
      nodeMap[acc.id] = {
        account: acc,
        parentId: extractRelationId(acc.parent_account_id),
        children: [],
        ownDebitCents: totals.debitCents,
        ownCreditCents: totals.creditCents,
        rolledDebitCents: totals.debitCents,
        rolledCreditCents: totals.creditCents,
        rolledBalanceCents: computeNormalBalanceCents(
          acc.account_type ?? "",
          totals.debitCents,
          totals.creditCents,
        ),
      };
    }

    const roots: TreeNode[] = [];
    for (const acc of accounts) {
      const node = nodeMap[acc.id];
      if (!node) continue;
      if (node.parentId && node.parentId !== acc.id && nodeMap[node.parentId]) {
        nodeMap[node.parentId].children.push(node);
      } else {
        roots.push(node);
      }
    }

    const visited = new Set<string>();
    function rollup(node: TreeNode) {
      if (visited.has(node.account.id)) return;
      visited.add(node.account.id);
      let debitSum = node.ownDebitCents;
      let creditSum = node.ownCreditCents;
      for (const child of node.children) {
        rollup(child);
        debitSum += child.rolledDebitCents;
        creditSum += child.rolledCreditCents;
      }
      node.rolledDebitCents = debitSum;
      node.rolledCreditCents = creditSum;
      node.rolledBalanceCents = computeNormalBalanceCents(
        node.account.account_type ?? "",
        debitSum,
        creditSum,
      );
    }

    for (const root of roots) {
      rollup(root);
    }

    return { roots, nodeMap };
  }, [accounts, balancesByAccount]);

  const summaryTotals = useMemo(() => {
    let totalDebitCents = 0;
    let totalCreditCents = 0;
    let assetCents = 0;
    let liabilityCents = 0;
    let equityCents = 0;
    for (const acc of accounts) {
      const totals = balancesByAccount[acc.id];
      if (!totals) continue;
      totalDebitCents += totals.debitCents;
      totalCreditCents += totals.creditCents;
      const t = normalizeType(acc.account_type);
      const bal = computeNormalBalanceCents(t, totals.debitCents, totals.creditCents);
      if (t === "asset") assetCents += bal;
      else if (t === "liability") liabilityCents += bal;
      else if (t === "equity") equityCents += bal;
    }
    return { totalDebitCents, totalCreditCents, assetCents, liabilityCents, equityCents };
  }, [accounts, balancesByAccount]);

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filteringActive = q.length > 0 || typeFilter !== "all";

    function nodeMatches(node: TreeNode): boolean {
      const typeOk = typeFilter === "all" || normalizeType(node.account.account_type) === typeFilter;
      if (!typeOk) return false;
      if (!q) return true;
      const code = String(node.account.code ?? "").toLowerCase();
      const name = String(node.account.name ?? "").toLowerCase();
      const subtype = String(node.account.account_subtype ?? "").toLowerCase();
      return code.includes(q) || name.includes(q) || subtype.includes(q);
    }

    function hasMatchingDescendant(node: TreeNode, seen: Set<string>): boolean {
      if (seen.has(node.account.id)) return false;
      seen.add(node.account.id);
      for (const child of node.children) {
        if (nodeMatches(child) || hasMatchingDescendant(child, seen)) {
          return true;
        }
      }
      return false;
    }

    const out: VisibleRow[] = [];
    const walked = new Set<string>();

    function walk(node: TreeNode, depth: number) {
      if (walked.has(node.account.id)) return;
      walked.add(node.account.id);

      const selfMatch = nodeMatches(node);
      const childMatch = filteringActive ? hasMatchingDescendant(node, new Set<string>()) : false;
      if (filteringActive && !selfMatch && !childMatch) return;

      const hasChildren = node.children.length > 0;
      const isExpanded = filteringActive ? true : Boolean(expandedIds[node.account.id]);
      out.push({ node, depth, hasChildren, isExpanded });

      if (hasChildren && isExpanded) {
        for (const child of node.children) {
          walk(child, depth + 1);
        }
      }
    }

    for (const root of treeData.roots) {
      walk(root, 0);
    }
    return out;
  }, [treeData, search, typeFilter, expandedIds]);

  function toggleExpand(accountId: string) {
    setExpandedIds((prev) => ({ ...prev, [accountId]: !prev[accountId] }));
  }

  function setAllExpanded(expand: boolean) {
    const next: Record<string, boolean> = {};
    for (const acc of accounts) {
      next[acc.id] = expand;
    }
    setExpandedIds(next);
  }

  function tagClass(accountType: string | undefined): string {
    const t = normalizeType(accountType);
    if (t === "asset" || t === "liability" || t === "equity" || t === "revenue" || t === "expense") {
      return "coa-tag coa-tag-" + t;
    }
    return "coa-tag";
  }

  return (
    <Fragment>
      <div className="coa-app">
        <header className="coa-header">
          <div className="coa-title-group">
            <h1 className="coa-title">Chart of Accounts</h1>
            <span className="coa-count-badge">{visibleRows.length} / {accounts.length}</span>
          </div>
          <div className="coa-controls">
            <input
              type="search"
              className="coa-search"
              placeholder="Search code, name, or subtype..."
              value={search}
              onInput={(e: Event) => setSearch((e.target as HTMLInputElement).value)}
            />
            <button type="button" className="coa-btn" onClick={() => setAllExpanded(true)}>
              Expand All
            </button>
            <button type="button" className="coa-btn" onClick={() => setAllExpanded(false)}>
              Collapse All
            </button>
            <button
              type="button"
              className="coa-btn"
              disabled={loading}
              onClick={() => void loadData()}
            >
              {loading ? "Loading..." : "Refresh"}
            </button>
          </div>
        </header>

        <div className="coa-pills">
          {ACCOUNT_FILTERS.map((filterKey) => (
            <button
              key={filterKey}
              type="button"
              className={"coa-pill" + (typeFilter === filterKey ? " active" : "")}
              onClick={() => setTypeFilter(filterKey)}
            >
              <span>{filterKey === "all" ? "All" : filterKey.charAt(0).toUpperCase() + filterKey.slice(1)}</span>
              <span>({typeCounts[filterKey] ?? 0})</span>
            </button>
          ))}
        </div>

        {errorMsg ? (
          <div className="coa-error" role="alert">
            <span>{errorMsg}</span>
            <button type="button" className="coa-btn" onClick={() => setErrorMsg(null)}>Dismiss</button>
          </div>
        ) : null}

        {aggregateUnavailable ? (
          <div className="coa-summary-label">
            Live journal line totals unavailable — showing 0.00 balances.
          </div>
        ) : null}

        <div className="coa-summary-grid">
          <div className="coa-summary-card">
            <span className="coa-summary-label">Total Debits</span>
            <span className="coa-summary-val">{formatCents(summaryTotals.totalDebitCents)}</span>
          </div>
          <div className="coa-summary-card">
            <span className="coa-summary-label">Total Credits</span>
            <span className="coa-summary-val">{formatCents(summaryTotals.totalCreditCents)}</span>
          </div>
          <div className="coa-summary-card">
            <span className="coa-summary-label">Assets</span>
            <span className="coa-summary-val">{formatCents(summaryTotals.assetCents)}</span>
          </div>
          <div className="coa-summary-card">
            <span className="coa-summary-label">Liabilities</span>
            <span className="coa-summary-val">{formatCents(summaryTotals.liabilityCents)}</span>
          </div>
          <div className="coa-summary-card">
            <span className="coa-summary-label">Equity</span>
            <span className="coa-summary-val">{formatCents(summaryTotals.equityCents)}</span>
          </div>
        </div>

        <section className="coa-panel">
          <div className="coa-table-wrap">
            <table className="coa-table">
              <thead>
                <tr>
                  <th>Account</th>
                  <th>Type</th>
                  <th>Subtype</th>
                  <th className="coa-num">Debit</th>
                  <th className="coa-num">Credit</th>
                  <th className="coa-num">Balance</th>
                </tr>
              </thead>
              <tbody>
                {loading && accounts.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="coa-empty">Loading chart of accounts...</td>
                  </tr>
                ) : visibleRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="coa-empty">No accounts match your filter.</td>
                  </tr>
                ) : (
                  visibleRows.map((row) => {
                    const acc = row.node.account;
                    const indentRem = row.depth * 1.4;
                    const rowClasses = "coa-row"
                      + (row.hasChildren ? " is-parent" : "")
                      + (acc.deprecated ? " is-deprecated" : "");
                    return (
                      <tr key={acc.id} className={rowClasses}>
                        <td>
                          <div className="coa-name-cell" style={{ paddingInlineStart: indentRem + "rem" }}>
                            {row.hasChildren ? (
                              <button
                                type="button"
                                className="coa-toggle"
                                aria-label={row.isExpanded ? "Collapse account" : "Expand account"}
                                onClick={() => toggleExpand(acc.id)}
                              >
                                {row.isExpanded ? "▾" : "▸"}
                              </button>
                            ) : (
                              <span className="coa-toggle-spacer" />
                            )}
                            <span className="coa-code">{acc.code ?? ""}</span>
                            <span>{acc.name ?? acc.id}</span>
                            {acc.reconcilable ? <span className="coa-badge-recon">Reconcilable</span> : null}
                            {acc.deprecated ? <span className="coa-badge-dep">Deprecated</span> : null}
                          </div>
                        </td>
                        <td>
                          <span className={tagClass(acc.account_type)}>
                            {acc.account_type ?? "—"}
                          </span>
                        </td>
                        <td>{acc.account_subtype ? String(acc.account_subtype) : "—"}</td>
                        <td className="coa-num">{formatCents(row.node.rolledDebitCents)}</td>
                        <td className="coa-num">{formatCents(row.node.rolledCreditCents)}</td>
                        <td className={"coa-num " + (row.node.rolledBalanceCents < 0 ? "coa-bal-neg" : "coa-bal-pos")}>
                          {formatCents(row.node.rolledBalanceCents)}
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

const root = document.getElementById("coa-tree-root");
if (root) {
  mount(CoaTreeApp, root);
}
`.trim();
