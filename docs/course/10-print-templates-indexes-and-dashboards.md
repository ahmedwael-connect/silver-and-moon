# Lesson 10: Print Templates, Indexes & Dashboards

## Learning Objectives

- Build a bilingual English/Arabic A4 Mustache print template (`job_sheet_invoice`).
- Add a composite B-tree index (`ix_ticket_status_due`) for fast overdue queries.
- Create the `service_desk_overview` Dashboard with KPI, Bar, and Donut widgets.

---

## Concept Explanation

1. **Print Templates (`_sys_print_templates`):** Safe Mustache rendering (`{{record.*}}`, `{{#if}}`, `{{#each}}`) with `direction: "auto"` (automatically switches between `ltr` and `rtl` based on `lang`), served with strict `PRINT_DOCUMENT_CSP`, and rendered to PDF via `ChromiumPdfRenderer`.
2. **User-Defined Indexes (`ixu_<16hex>`):** Created through the M2 planner on up to 6 fields.
3. **Dashboards & Aggregates (`POST /data/:app/:model/aggregate`):** Server-side `count`, `sum`, `avg`, `min`, `max` grouped by up to 3 fields, rendered with accessible SVG Bar and Donut charts.

---

## Hands-On Lab: Print, Index & Dashboard

### 1. Create `job_sheet_invoice` Print Template

In **Builder → `service_desk` → `service_ticket` → Print Templates**:

- **Name:** `job_sheet_invoice`
- **Label:** `Job Sheet & Tax Invoice (EN/AR)`
- **Paper Size:** `A4`, **Orientation:** `portrait`, **Direction:** `auto`
- **HTML Template:**
  ```html
  <div class="sheet">
    <div class="header">
      <div>
        <div class="title">Job Sheet &amp; Tax Invoice / أمر عمل وفاتورة ضريبية</div>
        <div class="meta">Ticket: {{record.ticket_number}} | Status: {{record.status}}</div>
      </div>
      <div class="meta">
        <div>Priority: {{record.priority}}</div>
        <div>Due: {{record.due_date}}</div>
      </div>
    </div>
    <table class="grid">
      <thead>
        <tr>
          <th>Issue / الوصف</th>
          <th>Labor Hours / ساعات العمل</th>
          <th>Hourly Rate / سعر الساعة</th>
          <th>Parts / قطع الغيار</th>
          <th>Discount % / الخصم</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>{{record.title}}</td>
          <td>{{record.labor_hours}}</td>
          <td>{{record.hourly_rate}}</td>
          <td>{{record.parts_cost}}</td>
          <td>{{record.discount_pct}}</td>
        </tr>
      </tbody>
    </table>
    <table class="totals">
      <tr>
        <td>Subtotal / الإجمالي الفرعي</td>
        <td>{{record.subtotal}}</td>
      </tr>
      <tr>
        <td>VAT (14%) / ضريبة القيمة المضافة</td>
        <td>{{record.vat_amount}}</td>
      </tr>
      <tr class="grand">
        <td>Total / الإجمالي النهائي</td>
        <td>{{record.total_amount}}</td>
      </tr>
    </table>
    {{#if record.resolution_notes}}
    <div class="notes">
      <strong>Resolution Notes / ملاحظات الإصلاح:</strong><br />
      {{record.resolution_notes}}
    </div>
    {{/if}}
  </div>
  ```

### 2. Add Composite Index `ix_ticket_status_due`

In **Builder → `service_desk` → `service_ticket` → Indexes**, add `ix_ticket_status_due` on `["status", "due_date"]` (`isUnique: false`).

### 3. Build `service_desk_overview` Dashboard

In **Builder → Dashboards**, create `service_desk_overview` with 5 widgets on `service_desk.service_ticket`:

- `kpi_revenue` (`kpi`, `sum` of `total_amount`, alias `total_revenue`)
- `kpi_tickets` (`kpi`, `count`, alias `ticket_count`)
- `kpi_avg_ticket` (`kpi`, `avg` of `total_amount`, alias `avg_ticket`)
- `bar_revenue_by_status` (`bar`, `groupBy: "status"`, `sum` of `total_amount`, alias `revenue`)
- `donut_tickets_by_priority` (`donut`, `groupBy: "priority"`, `count`, alias `count`)

---

## Check Your Work

- Open any `service_ticket` → **Print → Job Sheet & Tax Invoice (EN/AR)** and preview in both English and Arabic.
- Open **Dashboards → Service Desk Overview** to view live KPIs and charts.

---

## Common Pitfalls

- **Logical CSS in print templates:** Use `text-align: start` and `margin-inline-start: auto` so both LTR and RTL PDFs align cleanly.
- **No raw HTML interpolation:** `{{...}}` is always HTML-escaped to prevent XSS.
