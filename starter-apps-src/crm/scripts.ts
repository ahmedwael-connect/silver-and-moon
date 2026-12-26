import { script } from "@silvermoon/sdk";

export const scripts = [
  script({
    name: "seed_crm_defaults",
    label: "Seed CRM Defaults",
    trigger: "action",
    modelApiName: "crm_stage",
    watchFields: null,
    sourceTs: `const defaultStages = [
  { name: "New", sequence: 10, probability: "10.00", is_won: false, fold: false, is_active: true },
  { name: "Qualified", sequence: 20, probability: "35.00", is_won: false, fold: false, is_active: true },
  { name: "Proposition", sequence: 30, probability: "70.00", is_won: false, fold: false, is_active: true },
  { name: "Won", sequence: 40, probability: "100.00", is_won: true, fold: false, is_active: true },
  { name: "Lost", sequence: 50, probability: "0.00", is_won: false, fold: true, is_active: true },
];

const defaultLostReasons = [
  { name: "Too Expensive", code: "price", is_active: true },
  { name: "Competitor Chosen", code: "competitor", is_active: true },
  { name: "No Budget", code: "no_budget", is_active: true },
  { name: "No Response", code: "no_response", is_active: true },
];

const defaultTags = [
  { name: "Enterprise", color: "info" },
  { name: "Hot", color: "destructive" },
  { name: "Renewal", color: "success" },
  { name: "Inbound", color: "secondary" },
];

const defaultSources = [
  { name: "Company Website", channel: "website", campaign_name: "Organic Web", is_active: true },
  { name: "Partner Referral", channel: "referral", campaign_name: "Referral Program", is_active: true },
  { name: "LinkedIn Campaign", channel: "social", campaign_name: "B2B Outreach", is_active: true },
  { name: "Trade Event", channel: "event", campaign_name: "Annual Summit", is_active: true },
];

let stagesCreated = 0;
for (const stage of defaultStages) {
  const existing = db.query("crm", "crm_stage", {
    filter: { field: "name", op: "eq", value: stage.name },
    limit: 1,
  }).data;
  if (existing.length === 0) {
    db.create("crm", "crm_stage", stage);
    stagesCreated += 1;
  }
}

let lostReasonsCreated = 0;
for (const reason of defaultLostReasons) {
  const existing = db.query("crm", "crm_lost_reason", {
    filter: { field: "code", op: "eq", value: reason.code },
    limit: 1,
  }).data;
  if (existing.length === 0) {
    db.create("crm", "crm_lost_reason", reason);
    lostReasonsCreated += 1;
  }
}

let tagsCreated = 0;
for (const tag of defaultTags) {
  const existing = db.query("crm", "crm_tag", {
    filter: { field: "name", op: "eq", value: tag.name },
    limit: 1,
  }).data;
  if (existing.length === 0) {
    db.create("crm", "crm_tag", tag);
    tagsCreated += 1;
  }
}

let sourcesCreated = 0;
for (const src of defaultSources) {
  const existing = db.query("crm", "crm_source", {
    filter: { field: "name", op: "eq", value: src.name },
    limit: 1,
  }).data;
  if (existing.length === 0) {
    db.create("crm", "crm_source", src);
    sourcesCreated += 1;
  }
}

return {
  stagesCreated,
  lostReasonsCreated,
  tagsCreated,
  sourcesCreated,
};
`,
    enabled: true,
    version: 1,
  }),
  script({
    name: "convert_lead_to_quotation",
    label: "Convert Lead to Quotation",
    trigger: "action",
    modelApiName: "crm_lead",
    watchFields: null,
    sourceTs: `const lead = ctx.record;
const leadId = String(lead.id ?? "");
if (!leadId) {
  abort("VALIDATION_ERROR", "Lead record ID is required.");
}

if (lead.quotation_id) {
  return {
    quotationId: String(lead.quotation_id),
    alreadyLinked: true,
  };
}

const inputObj =
  (ctx as unknown as { payload?: Record<string, unknown>; input?: Record<string, unknown> })
    .payload ??
  (ctx as unknown as { input?: Record<string, unknown> }).input ??
  {};
let customerId = String(lead.contact_id ?? inputObj.customerId ?? "");

if (!customerId && lead.email) {
  const matches = db.query("contacts", "contact", {
    filter: { field: "email", op: "eq", value: String(lead.email) },
    limit: 1,
  }).data;
  if (matches.length > 0 && matches[0].id) {
    customerId = String(matches[0].id);
  }
}

if (!customerId) {
  abort(
    "VALIDATION_ERROR",
    "A customer contact is required to create a quotation. Link a contact, provide customerId, or set an email matching an existing contact.",
  );
}

const today = new Date().toISOString().slice(0, 10);
const orderPayload: Record<string, unknown> = {
  title: String(lead.name ?? "CRM Quotation"),
  customer_id: customerId,
  order_date: today,
  quantity: 1,
  unit_price: String(lead.expected_revenue ?? "0.00"),
  crm_lead_ref_id: leadId,
  status: "draft",
};

if (lead.partner_id) {
  orderPayload.partner_id = String(lead.partner_id);
}
if (lead.sales_team_id) {
  orderPayload.sales_team_id = String(lead.sales_team_id);
}
if (lead.account_id) {
  orderPayload.account_id = String(lead.account_id);
}

const quotation = db.create("sales", "sales_order", orderPayload);
const quotationId = String(quotation.id);

const currentStageKey = String(lead.stage_key ?? "new");
const leadPatch: Record<string, unknown> = {
  quotation_id: quotationId,
  lead_type: "opportunity",
};

if (currentStageKey === "new" || currentStageKey === "qualified") {
  leadPatch.stage_key = "proposition";
  const propStages = db.query("crm", "crm_stage", {
    filter: { field: "name", op: "eq", value: "Proposition" },
    limit: 1,
  }).data;
  if (propStages.length > 0 && propStages[0].id) {
    leadPatch.stage_id = String(propStages[0].id);
  }
}

db.update("crm", "crm_lead", leadId, leadPatch);

return {
  quotationId,
  stageKey: String(leadPatch.stage_key ?? currentStageKey),
};
`,
    enabled: true,
    version: 1,
  }),
  script({
    name: "mark_lead_won",
    label: "Mark Lead Won",
    trigger: "action",
    modelApiName: "crm_lead",
    watchFields: null,
    sourceTs: `const lead = ctx.record;
const leadId = String(lead.id ?? "");
if (!leadId) {
  abort("VALIDATION_ERROR", "Lead record ID is required.");
}

const patch: Record<string, unknown> = {
  stage_key: "won",
  probability: "100.00",
};

const wonStages = db.query("crm", "crm_stage", {
  filter: { field: "is_won", op: "eq", value: true },
  limit: 1,
}).data;
if (wonStages.length > 0 && wonStages[0].id) {
  patch.stage_id = String(wonStages[0].id);
}

db.update("crm", "crm_lead", leadId, patch);

return {
  leadId,
  stageKey: "won",
  probability: "100.00",
};
`,
    enabled: true,
    version: 1,
  }),
  script({
    name: "mark_lead_lost",
    label: "Mark Lead Lost",
    trigger: "action",
    modelApiName: "crm_lead",
    watchFields: null,
    sourceTs: `const lead = ctx.record;
const leadId = String(lead.id ?? "");
if (!leadId) {
  abort("VALIDATION_ERROR", "Lead record ID is required.");
}

const inputObj =
  (ctx as unknown as { payload?: Record<string, unknown>; input?: Record<string, unknown> })
    .payload ??
  (ctx as unknown as { input?: Record<string, unknown> }).input ??
  {};
const patch: Record<string, unknown> = {
  stage_key: "lost",
  probability: "0.00",
};

if (inputObj.lost_reason_id) {
  patch.lost_reason_id = String(inputObj.lost_reason_id);
} else if (inputObj.lostReasonId) {
  patch.lost_reason_id = String(inputObj.lostReasonId);
}

if (inputObj.lost_notes !== undefined && inputObj.lost_notes !== null) {
  patch.lost_notes = String(inputObj.lost_notes);
} else if (inputObj.lostNotes !== undefined && inputObj.lostNotes !== null) {
  patch.lost_notes = String(inputObj.lostNotes);
}

const lostStages = db.query("crm", "crm_stage", {
  filter: { field: "name", op: "eq", value: "Lost" },
  limit: 1,
}).data;
if (lostStages.length > 0 && lostStages[0].id) {
  patch.stage_id = String(lostStages[0].id);
}

db.update("crm", "crm_lead", leadId, patch);

return {
  leadId,
  stageKey: "lost",
  probability: "0.00",
};
`,
    enabled: true,
    version: 1,
  }),
];
