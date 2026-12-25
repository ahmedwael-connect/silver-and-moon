import { sequence, rule, wizard, permission, savedView } from "@silvermoon/sdk";

export const sequences = [
  sequence({
    name: "invoice_seq",
    label: "Invoice Sequence",
    prefix: "INV-{YYYY}-",
    suffix: "",
    padding: 4,
    step: 1,
    startValue: 1,
    resetPeriod: "yearly",
    enabled: true,
  }),
  sequence({
    name: "journal_entry_seq",
    label: "Journal Entry Sequence",
    prefix: "JE-{YYYY}-",
    suffix: "",
    padding: 4,
    step: 1,
    startValue: 1,
    resetPeriod: "yearly",
    enabled: true,
  }),
  sequence({
    name: "payment_seq",
    label: "Payment Sequence",
    prefix: "PAY-{YYYY}-",
    suffix: "",
    padding: 4,
    step: 1,
    startValue: 1,
    resetPeriod: "yearly",
    enabled: true,
  }),
];

export const rules = [
  rule({
    modelApiName: "journal_line",
    name: "valid_journal_line_debit",
    label: "Non-Negative Debit",
    kind: "validation",
    targetField: null,
    watchField: null,
    expression: "debit >= 0",
    conditionExpr: null,
    message: "Debit cannot be negative",
    uiEffect: null,
    enabled: true,
  }),
  rule({
    modelApiName: "journal_line",
    name: "valid_journal_line_credit",
    label: "Non-Negative Credit",
    kind: "validation",
    targetField: null,
    watchField: null,
    expression: "credit >= 0",
    conditionExpr: null,
    message: "Credit cannot be negative",
    uiEffect: null,
    enabled: true,
  }),
  rule({
    modelApiName: "payment",
    name: "valid_payment_amount",
    label: "Positive Payment Amount",
    kind: "validation",
    targetField: null,
    watchField: null,
    expression: "amount > 0",
    conditionExpr: null,
    message: "Payment amount must be greater than zero",
    uiEffect: null,
    enabled: true,
  }),
  rule({
    modelApiName: "invoice",
    name: "valid_invoice_tax_rate",
    label: "Valid Tax Rate Range",
    kind: "validation",
    targetField: null,
    watchField: null,
    expression: "tax_rate == null || (tax_rate >= 0 && tax_rate <= 100)",
    conditionExpr: null,
    message: "Tax rate must be between 0 and 100",
    uiEffect: null,
    enabled: true,
  }),
];

export const wizards = [
  wizard({
    scriptName: "submit_record_payment_wizard",
    name: "record_payment_wizard",
    title: "Record Payment",
    description: "Record a customer payment against this posted invoice.",
    submitLabel: "Record Payment",
    fields: [
      {
        apiName: "amount",
        label: "Payment Amount",
        type: "decimal",
        required: true,
        config: {
          precision: 14,
          scale: 2,
        },
      },
      {
        apiName: "method",
        label: "Payment Method",
        type: "select",
        required: true,
        config: {
          options: [
            {
              label: "Cash",
              value: "cash",
            },
            {
              label: "Bank Transfer",
              value: "bank_transfer",
            },
            {
              label: "Card",
              value: "card",
            },
            {
              label: "Check",
              value: "check",
            },
          ],
        },
      },
      {
        apiName: "payment_date",
        label: "Payment Date",
        type: "date",
        required: true,
        config: {},
      },
      {
        apiName: "reference",
        label: "Reference",
        type: "text",
        required: false,
        config: {},
      },
    ],
    allowedRoles: [],
    enabled: true,
  }),
];

export const permissions = [
  permission({
    role: "user",
    modelApiName: "gl_account",
    canRead: true,
    canCreate: true,
    canUpdate: true,
    canDelete: false,
  }),
  permission({
    role: "viewer",
    modelApiName: "gl_account",
    canRead: true,
    canCreate: false,
    canUpdate: false,
    canDelete: false,
  }),
  permission({
    role: "user",
    modelApiName: "journal_entry",
    canRead: true,
    canCreate: true,
    canUpdate: true,
    canDelete: false,
  }),
  permission({
    role: "viewer",
    modelApiName: "journal_entry",
    canRead: true,
    canCreate: false,
    canUpdate: false,
    canDelete: false,
  }),
  permission({
    role: "user",
    modelApiName: "journal_line",
    canRead: true,
    canCreate: true,
    canUpdate: true,
    canDelete: false,
  }),
  permission({
    role: "viewer",
    modelApiName: "journal_line",
    canRead: true,
    canCreate: false,
    canUpdate: false,
    canDelete: false,
  }),
  permission({
    role: "user",
    modelApiName: "invoice",
    canRead: true,
    canCreate: true,
    canUpdate: true,
    canDelete: false,
  }),
  permission({
    role: "viewer",
    modelApiName: "invoice",
    canRead: true,
    canCreate: false,
    canUpdate: false,
    canDelete: false,
  }),
  permission({
    role: "user",
    modelApiName: "payment",
    canRead: true,
    canCreate: true,
    canUpdate: true,
    canDelete: false,
  }),
  permission({
    role: "viewer",
    modelApiName: "payment",
    canRead: true,
    canCreate: false,
    canUpdate: false,
    canDelete: false,
  }),
];

export const savedViews = [
  savedView({
    modelApiName: "invoice",
    name: "invoices_board",
    label: "Invoices Board",
    isDefault: true,
    config: {
      sort: [
        {
          field: "invoice_date",
          direction: "desc",
        },
      ],
      viewMode: "kanban",
      groupBy: "status",
    },
  }),
  savedView({
    modelApiName: "invoice",
    name: "due_calendar",
    label: "Due Dates Calendar",
    isDefault: false,
    config: {
      viewMode: "calendar",
      dateField: "due_date",
    },
  }),
  savedView({
    modelApiName: "journal_entry",
    name: "journal_entries",
    label: "Journal Entries",
    isDefault: true,
    config: {
      sort: [
        {
          field: "entry_date",
          direction: "desc",
        },
      ],
      viewMode: "table",
    },
  }),
];
