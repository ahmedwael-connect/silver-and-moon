export type DashboardErrorCode =
  "DASHBOARD_NOT_FOUND" | "DASHBOARD_NAME_TAKEN" | "INVALID_INPUT" | "APP_NOT_FOUND" | "PLAN_STALE";

const STATUS_MAP: Record<DashboardErrorCode, number> = {
  DASHBOARD_NOT_FOUND: 404,
  DASHBOARD_NAME_TAKEN: 409,
  INVALID_INPUT: 400,
  APP_NOT_FOUND: 404,
  PLAN_STALE: 409,
};

export class DashboardError extends Error {
  readonly code: DashboardErrorCode;
  readonly statusCode: number;

  constructor(code: DashboardErrorCode, message: string) {
    super(message);
    this.name = "DashboardError";
    this.code = code;
    this.statusCode = STATUS_MAP[code];
  }
}
