import { printTemplate } from "@silvermoon/sdk";

export const printTemplates = [
  printTemplate({
    modelApiName: "purchase_order",
    name: "rfq_po_document",
    label: "RFQ / Purchase Order",
    htmlTemplate:
      '<div class="po-box">\n  <div class="header">\n    <div>\n      <h1 class="title">Purchase Order / RFQ</h1>\n      <div class="subtitle">{{company.name}}</div>\n    </div>\n    <div>\n      <div><strong>{{record.name}}</strong></div>\n      <div>Status: {{record.status}}</div>\n      <div>Order Date: {{record.order_date}}</div>\n      {{#if record.date_planned}}<div>Expected Arrival: {{record.date_planned}}</div>{{/if}}\n    </div>\n  </div>\n  <div class="meta-grid">\n    <div><strong>Vendor:</strong> {{record.vendor_id.name}}</div>\n    <div><strong>Vendor Ref:</strong> {{record.vendor_ref}}</div>\n    <div><strong>Currency:</strong> {{record.currency_code}}</div>\n    <div><strong>3-Way Match:</strong> {{record.three_way_match}}</div>\n  </div>\n  <table class="totals">\n    <tr>\n      <td>Untaxed Amount</td>\n      <td>{{record.amount_untaxed}}</td>\n    </tr>\n    <tr>\n      <td>Taxes</td>\n      <td>{{record.amount_tax}}</td>\n    </tr>\n    <tr class="grand">\n      <td>Total</td>\n      <td>{{record.amount_total}}</td>\n    </tr>\n  </table>\n  {{#if record.notes}}\n  <p class="notes"><strong>Notes:</strong> {{record.notes}}</p>\n  {{/if}}\n</div>',
    css: ".po-box { font-family: system-ui, sans-serif; max-width: 780px; margin: 0 auto; padding: 24px; color: #111827; }\n.header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #1f2937; padding-bottom: 16px; margin-bottom: 24px; }\n.title { font-size: 22px; font-weight: 700; margin: 0; }\n.subtitle { font-size: 14px; color: #4b5563; margin-top: 4px; }\n.meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 24px; font-size: 14px; }\n.totals { width: 320px; margin-inline-start: auto; border-collapse: collapse; }\n.totals td { padding: 8px 10px; border-bottom: 1px solid #e5e7eb; font-size: 14px; }\n.totals tr.grand td { font-weight: 700; font-size: 16px; border-top: 2px solid #1f2937; border-bottom: none; }\n.notes { margin-top: 24px; font-size: 13px; color: #374151; }",
    paperSize: "A4",
    orientation: "portrait",
    direction: "auto",
    enabled: true,
  }),
];
