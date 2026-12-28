export interface HealthResponse {
  status: "ok";
  db: "up" | "down";
  version: string;
}

import type { UserCompanyMembershipDto } from "./companies.js";
import type { ErrorDetail } from "./data.js";

export interface ErrorResponse {
  error: {
    code: string;
    message: string;
    details?: ErrorDetail[];
  };
}

export interface AuthUser {
  id: string;
  roles: string[];
  email?: string;
  displayName?: string;
  companies?: UserCompanyMembershipDto[];
  canUseDevMode?: boolean;
  database?: string;
}

export * from "./actions.js";
export * from "./admin.js";
export * from "./analytics.js";
export * from "./app-menus.js";
export * from "./app-settings.js";
export * from "./attachments.js";
export * from "./auth.js";
export * from "./automations.js";
export * from "./catalog.js";
export * from "./chatter.js";
export * from "./companies.js";
export * from "./compat.js";
export * from "./csv.js";
export * from "./currencies.js";
export * from "./custom-views.js";
export * from "./data.js";
export * from "./date-math.js";
export * from "./db-manager.js";
export * from "./decimal.js";
export * from "./doc-conversions.js";
export * from "./email-templates.js";
export * from "./errors.js";
export * from "./expression.js";
export * from "./field-logic.js";
export * from "./gallery.js";
export * from "./integrations.js";
export * from "./jobs.js";
export * from "./ledger.js";
export * from "./metadata.js";
export * from "./model-extensions.js";
export * from "./notifications.js";
export * from "./packages.js";
export * from "./portal-links.js";
export * from "./print-codes.js";
export * from "./print-design.js";
export * from "./print-templates.js";
export * from "./rebuild.js";
export * from "./record-rules.js";
export * from "./related-fields.js";
export * from "./richtext.js";
export * from "./routes.js";
export * from "./rules.js";
export * from "./scripting.js";
export * from "./search.js";
export * from "./sequences.js";
export * from "./validators.js";
export * from "./view-config.js";
export * from "./views.js";
export * from "./wizards.js";
export * from "./workflows.js";
