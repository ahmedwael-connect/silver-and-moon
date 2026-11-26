import { AUTH_EVENT_TYPES, type AuthEventType } from "@erp/shared";

export const SECURITY_LOG_PAGE_SIZES = [25, 50, 100] as const;
export const DEFAULT_SECURITY_LOG_PAGE_SIZE = 25;

const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export interface SecurityLogUrlState {
  event: AuthEventType | "all";
  email: string;
  from: string;
  to: string;
  page: number;
  size: number;
  hadInvalidParams: boolean;
}

function isValidDateOnly(value: string): boolean {
  if (!DATE_ONLY_REGEX.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
}

export function parseSecurityLogSearchParams(params: URLSearchParams): SecurityLogUrlState {
  let hadInvalidParams = false;

  const rawEvent = params.get("event") ?? "";
  let event: AuthEventType | "all" = "all";
  if (rawEvent !== "" && rawEvent !== "all") {
    if ((AUTH_EVENT_TYPES as readonly string[]).includes(rawEvent)) {
      event = rawEvent as AuthEventType;
    } else {
      hadInvalidParams = true;
    }
  }

  const email = (params.get("email") ?? "").trim();

  const rawFrom = params.get("from") ?? "";
  let from = "";
  if (rawFrom !== "") {
    if (isValidDateOnly(rawFrom)) {
      from = rawFrom;
    } else {
      hadInvalidParams = true;
    }
  }

  const rawTo = params.get("to") ?? "";
  let to = "";
  if (rawTo !== "") {
    if (isValidDateOnly(rawTo)) {
      to = rawTo;
    } else {
      hadInvalidParams = true;
    }
  }

  if (from !== "" && to !== "" && from > to) {
    from = "";
    to = "";
    hadInvalidParams = true;
  }

  const rawPage = params.get("page");
  let page = 1;
  if (rawPage !== null && rawPage !== "") {
    const parsed = Number(rawPage);
    if (Number.isInteger(parsed) && parsed >= 1) {
      page = parsed;
    } else {
      hadInvalidParams = true;
    }
  }

  const rawSize = params.get("size");
  let size = DEFAULT_SECURITY_LOG_PAGE_SIZE;
  if (rawSize !== null && rawSize !== "") {
    const parsed = Number(rawSize);
    if ((SECURITY_LOG_PAGE_SIZES as readonly number[]).includes(parsed)) {
      size = parsed;
    } else {
      hadInvalidParams = true;
    }
  }

  return { event, email, from, to, page, size, hadInvalidParams };
}

export function serializeSecurityLogSearchParams(
  state: Omit<SecurityLogUrlState, "hadInvalidParams">,
): URLSearchParams {
  const qs = new URLSearchParams();
  if (state.event !== "all") qs.set("event", state.event);
  if (state.email.trim()) qs.set("email", state.email.trim());
  if (state.from) qs.set("from", state.from);
  if (state.to) qs.set("to", state.to);
  if (state.page > 1) qs.set("page", String(state.page));
  if (state.size !== DEFAULT_SECURITY_LOG_PAGE_SIZE) qs.set("size", String(state.size));
  return qs;
}
