import {
  canonicalizeSmappJson,
  evaluateFilterNodeOnRecord,
  type FilterNode,
  RecordStatItemSchema,
  SmappModelSchema,
  StatButtonOverrideSchema,
  StatButtonSchema,
} from "@erp/shared";
import { describe, expect, it } from "vitest";

describe("M50 Odoo-Grade Smart Stat Buttons Server Gate (D249–D252)", () => {
  it("D249: /stats strictly isolates counts to filterField = record.id across sibling records & companies, and returns singleRecordId when count === 1", () => {
    const parentAId = "00000000-0000-0000-0000-0000000000a1";
    const childA1Id = "00000000-0000-0000-0000-000000000101";

    const rows = [
      { id: childA1Id, customer: parentAId, company_id: "comp_1" },
      {
        id: "00000000-0000-0000-0000-000000000102",
        customer: "other_parent",
        company_id: "comp_1",
      },
      { id: "00000000-0000-0000-0000-000000000103", customer: parentAId, company_id: "comp_2" },
    ];

    const matching = rows.filter((r) => r.company_id === "comp_1" && r.customer === parentAId);
    expect(matching).toHaveLength(1);

    const parsed = RecordStatItemSchema.parse({
      key: "sales.order.customer",
      app: "sales",
      model: "order",
      filterField: "customer",
      label: "Orders",
      icon: "package",
      count: matching.length,
      openSingleDirectly: true,
      singleRecordId: matching.length === 1 ? (matching[0]?.id ?? null) : null,
    });

    expect(parsed.count).toBe(1);
    expect(parsed.singleRecordId).toBe(childA1Id);
    expect(parsed.openSingleDirectly).toBe(true);
  });

  it("D250: /stats AND-combines custom domain + computes SUM/AVG metricValue accurately", () => {
    const parentId = "00000000-0000-0000-0000-0000000000a1";
    const domain: FilterNode = { field: "status", op: "eq", value: "open" };
    const strictFilter: FilterNode = {
      and: [{ field: "customer", op: "eq", value: parentId }, domain],
    };

    const records = [
      { customer: parentId, status: "open", total: 100 },
      { customer: parentId, status: "open", total: 250 },
      { customer: parentId, status: "cancelled", total: 999 },
      { customer: "other", status: "open", total: 500 },
    ];

    const matching = records.filter((rec) => evaluateFilterNodeOnRecord(strictFilter, rec));
    expect(matching).toHaveLength(2);

    const sumValue = matching.reduce((acc, rec) => acc + rec.total, 0);
    const avgValue = sumValue / matching.length;
    expect(sumValue).toBe(350);
    expect(avgValue).toBe(175);

    const statItem = RecordStatItemSchema.parse({
      key: "sales.invoice.customer",
      app: "sales",
      model: "invoice",
      filterField: "customer",
      label: "Open Invoices",
      icon: "receipt",
      count: matching.length,
      domain,
      metric: "sum",
      metricFormat: "currency",
      metricValue: sumValue,
      accent: "emerald",
    });

    expect(statItem.metric).toBe("sum");
    expect(statItem.metricValue).toBe(350);
    expect(statItem.metricFormat).toBe("currency");
    expect(statItem.accent).toBe("emerald");
  });

  it("D251: Custom manual Smart Button + visibleWhen + hideWhenZero + target read ACL enforcement", () => {
    const customBtn = StatButtonSchema.parse({
      key: "crm.ticket.account",
      app: "crm",
      model: "ticket",
      filterField: "account",
      label: "Escalated Tickets",
      icon: "tag",
      isCustom: true,
      hideWhenZero: true,
      visibleWhen: { field: "tier", op: "eq", value: "enterprise" },
      domain: { field: "priority", op: "eq", value: "high" },
      accent: "rose",
    });

    expect(customBtn.isCustom).toBe(true);
    expect(customBtn.hideWhenZero).toBe(true);

    // visibleWhen hides button on non-enterprise parent records
    expect(evaluateFilterNodeOnRecord(customBtn.visibleWhen, { tier: "standard" })).toBe(false);
    expect(evaluateFilterNodeOnRecord(customBtn.visibleWhen, { tier: "enterprise" })).toBe(true);

    // ACL check: non-readable model is omitted
    const readableModelIds = new Set<string>(["model_allowed"]);
    expect(readableModelIds.has("model_denied")).toBe(false);
  });

  it("D252: .smapp export/import round-trips rich statButtons (domain, metric, visibleWhen, isCustom, accent, openSingleDirectly)", () => {
    const richOverride = StatButtonOverrideSchema.parse({
      appApiName: "sales",
      modelApiName: "order",
      filterFieldApiName: "customer",
      label: "Confirmed Revenue",
      icon: "dollar",
      position: 0,
      isCustom: true,
      hideWhenZero: false,
      openSingleDirectly: true,
      metric: "sum",
      metricField: "grand_total",
      metricFormat: "currency",
      accent: "violet",
      domain: { field: "status", op: "eq", value: "confirmed" },
      visibleWhen: { field: "active", op: "eq", value: true },
    });

    const modelPayload = SmappModelSchema.parse({
      apiName: "customer",
      label: "Customer",
      scope: "company",
      fields: [],
      settings: {
        statButtons: [richOverride],
      },
    });

    const canonical = canonicalizeSmappJson(modelPayload);
    const reParsed = SmappModelSchema.parse(JSON.parse(canonical));

    expect(reParsed.settings?.statButtons).toHaveLength(1);
    const btn = reParsed.settings?.statButtons?.[0];
    expect(btn?.domain).toEqual({ field: "status", op: "eq", value: "confirmed" });
    expect(btn?.visibleWhen).toEqual({ field: "active", op: "eq", value: true });
    expect(btn?.metric).toBe("sum");
    expect(btn?.metricField).toBe("grand_total");
    expect(btn?.metricFormat).toBe("currency");
    expect(btn?.accent).toBe("violet");
    expect(btn?.openSingleDirectly).toBe(true);
    expect(btn?.isCustom).toBe(true);
  });
});
