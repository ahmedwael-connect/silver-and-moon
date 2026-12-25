import { printTemplate } from "@silvermoon/sdk";

export const printTemplates = [
  printTemplate({
    modelApiName: "invoice",
    name: "tax_invoice",
    label: "Tax Invoice — فاتورة ضريبية",
    htmlTemplate:
      '<div class="invoice-box">\n  <div class="header">\n    <div>\n      <h1 class="title">Tax Invoice</h1>\n      <div class="subtitle">فاتورة ضريبية — {{company.name}}</div>\n    </div>\n    <div>\n      <div><strong>{{record.invoice_number}}</strong></div>\n      <div>Status / الحالة: {{record.status}}</div>\n      <div>Invoice Date / تاريخ الفاتورة: {{record.invoice_date}}</div>\n      <div>Due Date / تاريخ الاستحقاق: {{record.due_date}}</div>\n    </div>\n  </div>\n  <div class="meta-grid">\n    <div><strong>Subtotal / المجموع الفرعي:</strong> {{record.subtotal}}</div>\n    <div><strong>VAT Rate / نسبة الضريبة:</strong> {{record.tax_rate}}%</div>\n  </div>\n  <table class="totals">\n    <tr>\n      <td>Subtotal / المجموع الفرعي</td>\n      <td>{{record.subtotal}}</td>\n    </tr>\n    <tr>\n      <td>VAT ({{record.tax_rate}}%) / ضريبة القيمة المضافة</td>\n      <td>{{record.tax_amount}}</td>\n    </tr>\n    <tr class="grand">\n      <td>Total / الإجمالي النهائي</td>\n      <td>{{record.total}}</td>\n    </tr>\n    <tr>\n      <td>Amount Paid / المدفوع</td>\n      <td>{{record.amount_paid}}</td>\n    </tr>\n    <tr>\n      <td>Balance Due / الرصيد المستحق</td>\n      <td>{{record.balance_due}}</td>\n    </tr>\n  </table>\n  {{#if record.notes}}\n  <p><strong>Notes / ملاحظات:</strong> {{record.notes}}</p>\n  {{/if}}\n</div>\n<div class="m2o-meta"><p><strong>Customer:</strong> {{record.customer_id.full_name}} | <strong>Account:</strong> {{record.account_id.name}} | <strong>Sales Order:</strong> {{record.sales_order_id.order_number}}</p></div>',
    css: ".invoice-box { font-family: 'IBM Plex Sans Arabic', 'Cairo', 'Noto Sans Arabic', system-ui, sans-serif; max-width: 780px; margin: 0 auto; padding: 24px; color: #111827; }\n.header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #1f2937; padding-bottom: 16px; margin-bottom: 24px; }\n.title { font-size: 22px; font-weight: 700; margin: 0; }\n.subtitle { font-size: 14px; color: #4b5563; margin-top: 4px; }\n.meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 24px; font-size: 14px; }\n.totals { width: 340px; margin-inline-start: auto; border-collapse: collapse; }\n.totals td { padding: 8px 10px; border-bottom: 1px solid #e5e7eb; font-size: 14px; }\n.totals tr.grand td { font-weight: 700; font-size: 16px; border-top: 2px solid #1f2937; border-bottom: none; }",
    paperSize: "A4",
    orientation: "portrait",
    direction: "auto",
    enabled: true,
  }),
];
