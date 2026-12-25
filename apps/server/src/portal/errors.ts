export type PortalLinkErrorCode =
  | "PORTAL_LINK_NOT_FOUND"
  | "PORTAL_LINK_EXPIRED"
  | "PORTAL_LINK_REVOKED"
  | "PORTAL_ACTION_NOT_ALLOWED"
  | "PORTAL_ALREADY_DECIDED"
  | "PRINT_TEMPLATE_NOT_FOUND";

const STATUS_MAP: Record<PortalLinkErrorCode, number> = {
  PORTAL_LINK_NOT_FOUND: 404,
  PORTAL_LINK_EXPIRED: 410,
  PORTAL_LINK_REVOKED: 410,
  PORTAL_ACTION_NOT_ALLOWED: 403,
  PORTAL_ALREADY_DECIDED: 409,
  PRINT_TEMPLATE_NOT_FOUND: 404,
};

export class PortalLinkError extends Error {
  readonly code: PortalLinkErrorCode;
  readonly statusCode: number;

  constructor(code: PortalLinkErrorCode, message: string, statusCode?: number) {
    super(message);
    this.name = "PortalLinkError";
    this.code = code;
    this.statusCode = statusCode ?? STATUS_MAP[code];
  }
}
