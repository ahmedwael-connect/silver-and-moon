export const USERS_PAGE_SIZES = [25, 50, 100] as const;
export type UsersPageSize = (typeof USERS_PAGE_SIZES)[number];
export const DEFAULT_USERS_PAGE_SIZE: UsersPageSize = 50;

export const USERS_ACTIVE_FILTERS = ["all", "active", "inactive"] as const;
export type UsersActiveFilter = (typeof USERS_ACTIVE_FILTERS)[number];

export interface UsersListState {
  q: string;
  active: UsersActiveFilter;
  page: number;
  size: UsersPageSize;
}

export interface ParsedUsersListState {
  state: UsersListState;
  hadInvalidParams: boolean;
}

export function isUsersPageSize(value: number): value is UsersPageSize {
  return value === 25 || value === 50 || value === 100;
}

function isUsersActiveFilter(value: string): value is UsersActiveFilter {
  return value === "all" || value === "active" || value === "inactive";
}

export function parseUsersListState(searchParams: URLSearchParams): ParsedUsersListState {
  let hadInvalidParams = false;

  const rawQ = searchParams.get("q");
  let q = "";
  if (rawQ !== null) {
    if (rawQ.length > 200) {
      hadInvalidParams = true;
      q = rawQ.slice(0, 200);
    } else {
      q = rawQ;
    }
  }

  const rawActive = searchParams.get("active");
  let active: UsersActiveFilter = "all";
  if (rawActive !== null) {
    if (isUsersActiveFilter(rawActive)) {
      active = rawActive;
    } else {
      hadInvalidParams = true;
    }
  }

  const rawPage = searchParams.get("page");
  let page = 1;
  if (rawPage !== null) {
    if (/^\d+$/.test(rawPage)) {
      const parsed = Number(rawPage);
      if (Number.isSafeInteger(parsed) && parsed >= 1) {
        page = parsed;
      } else {
        hadInvalidParams = true;
      }
    } else {
      hadInvalidParams = true;
    }
  }

  const rawSize = searchParams.get("size");
  let size: UsersPageSize = DEFAULT_USERS_PAGE_SIZE;
  if (rawSize !== null) {
    if (/^\d+$/.test(rawSize)) {
      const parsed = Number(rawSize);
      if (isUsersPageSize(parsed)) {
        size = parsed;
      } else {
        hadInvalidParams = true;
      }
    } else {
      hadInvalidParams = true;
    }
  }

  return {
    state: { q, active, page, size },
    hadInvalidParams,
  };
}

export function serializeUsersListState(state: UsersListState): URLSearchParams {
  const params = new URLSearchParams();
  const trimmedQ = state.q.trim();
  if (trimmedQ.length > 0) {
    params.set("q", trimmedQ);
  }
  if (state.active !== "all") {
    params.set("active", state.active);
  }
  if (state.page > 1) {
    params.set("page", String(state.page));
  }
  if (state.size !== DEFAULT_USERS_PAGE_SIZE) {
    params.set("size", String(state.size));
  }
  return params;
}

export interface UsersListApiQuery {
  q?: string;
  isActive?: boolean;
  limit: number;
  offset: number;
  withTotal: true;
}

export function usersListStateToApiQuery(state: UsersListState): UsersListApiQuery {
  const query: UsersListApiQuery = {
    limit: state.size,
    offset: (state.page - 1) * state.size,
    withTotal: true,
  };
  const trimmedQ = state.q.trim();
  if (trimmedQ.length > 0) {
    query.q = trimmedQ;
  }
  if (state.active === "active") {
    query.isActive = true;
  } else if (state.active === "inactive") {
    query.isActive = false;
  }
  return query;
}
