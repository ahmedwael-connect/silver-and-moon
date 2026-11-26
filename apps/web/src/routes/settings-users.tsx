import { useQuery } from "@tanstack/react-query";
import { Plus, Search } from "lucide-react";
import { type ReactElement, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { EmptyState } from "@/components/state/EmptyState";
import { ErrorState } from "@/components/state/ErrorState";
import { PageLoading } from "@/components/state/PageLoading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CreateUserDialog } from "@/features/settings/CreateUserDialog";
import { formatAdminTimestamp } from "@/features/settings/format-timestamp";
import { mergeRoleSuggestions } from "@/features/settings/user-form";
import {
  DEFAULT_USERS_PAGE_SIZE,
  isUsersPageSize,
  parseUsersListState,
  serializeUsersListState,
  USERS_ACTIVE_FILTERS,
  USERS_PAGE_SIZES,
  type UsersActiveFilter,
  type UsersListState,
  usersListStateToApiQuery,
} from "@/features/settings/users-list-state";
import { fetchAdminCompanies, fetchAdminUsers, fetchMetaPermissions } from "@/lib/api/admin";
import { queryKeys } from "@/lib/query-keys";

export function SettingsUsersPage(): ReactElement {
  const { t, i18n } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [createOpen, setCreateOpen] = useState(false);

  const parsed = useMemo(() => parseUsersListState(searchParams), [searchParams]);
  const { state, hadInvalidParams } = parsed;
  const [searchInput, setSearchInput] = useState(state.q);

  useEffect(() => {
    setSearchInput(state.q);
  }, [state.q]);

  // Debounce search input updates to URL by 300ms
  useEffect(() => {
    const trimmedInput = searchInput.trim();
    if (trimmedInput === state.q.trim()) return;
    const timer = window.setTimeout(() => {
      setSearchParams(
        serializeUsersListState({
          q: trimmedInput,
          active: state.active,
          page: 1,
          size: state.size,
        }),
        { replace: true },
      );
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput, state.q, state.active, state.size, setSearchParams]);

  function updateUrlState(next: UsersListState): void {
    setSearchParams(serializeUsersListState(next), { replace: true });
  }

  const apiQuery = useMemo(() => usersListStateToApiQuery(state), [state]);

  const usersQuery = useQuery({
    queryKey: queryKeys.admin.users(apiQuery as unknown as Record<string, unknown>),
    queryFn: ({ signal }) => fetchAdminUsers(apiQuery, signal),
  });

  const companiesQuery = useQuery({
    queryKey: queryKeys.admin.companies(),
    queryFn: ({ signal }) => fetchAdminCompanies(signal),
  });

  const permissionsQuery = useQuery({
    queryKey: queryKeys.meta.permissions(),
    queryFn: ({ signal }) => fetchMetaPermissions(signal),
  });

  const roleSuggestions = useMemo(
    () =>
      mergeRoleSuggestions({
        permissionRoles: (permissionsQuery.data ?? []).map((p) => p.role),
        userRoles: (usersQuery.data?.data ?? []).flatMap((u) => u.roles),
      }),
    [permissionsQuery.data, usersQuery.data],
  );

  const hasActiveFilters = state.q.trim().length > 0 || state.active !== "all";
  const rows = usersQuery.data?.data ?? [];
  const pageMeta = usersQuery.data?.page;
  const total = pageMeta?.total ?? rows.length;
  const totalPages = Math.max(1, Math.ceil(total / state.size));
  const rangeFrom = total === 0 ? 0 : (state.page - 1) * state.size + 1;
  const rangeTo = Math.min(total, (state.page - 1) * state.size + rows.length);

  function filterLabel(filter: UsersActiveFilter): string {
    if (filter === "active") return t("settings.users.filterActive");
    if (filter === "inactive") return t("settings.users.filterInactive");
    return t("settings.users.filterAll");
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">{t("settings.users.heading")}</h1>
          <p className="text-sm text-muted-foreground">{t("settings.users.subtitle")}</p>
        </div>
        <Button type="button" onClick={() => setCreateOpen(true)} data-testid="new-user-btn">
          <Plus className="me-1.5 h-4 w-4" aria-hidden="true" />
          <span>{t("settings.users.newUser")}</span>
        </Button>
      </div>

      {hadInvalidParams && (
        <div
          role="status"
          className="rounded-md border border-border bg-muted/50 px-3 py-2 text-sm text-foreground"
        >
          {t("settings.users.invalidParamsNotice")}
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[220px] flex-1 space-y-1.5">
          <Label htmlFor="users-search-input">{t("settings.users.searchLabel")}</Label>
          <div className="relative">
            <Search
              className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              id="users-search-input"
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t("settings.users.searchPlaceholder")}
              className="ps-9"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <span className="block text-sm font-medium">{t("settings.users.filterLabel")}</span>
          <div
            role="group"
            aria-label={t("settings.users.filterLabel")}
            className="inline-flex rounded-md border border-input bg-background p-0.5"
          >
            {USERS_ACTIVE_FILTERS.map((filter) => (
              <Button
                key={filter}
                type="button"
                size="sm"
                variant={state.active === filter ? "default" : "ghost"}
                onClick={() => updateUrlState({ ...state, active: filter, page: 1 })}
                aria-pressed={state.active === filter}
              >
                {filterLabel(filter)}
              </Button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="users-page-size">{t("settings.users.pageSizeLabel")}</Label>
          <select
            id="users-page-size"
            value={state.size}
            onChange={(e) => {
              const nextSize = Number(e.target.value);
              if (isUsersPageSize(nextSize)) {
                updateUrlState({ ...state, size: nextSize, page: 1 });
              }
            }}
            className="flex h-9 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {USERS_PAGE_SIZES.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </div>
      </div>

      {usersQuery.isPending && <PageLoading />}

      {usersQuery.isError && (
        <ErrorState error={usersQuery.error} onRetry={() => void usersQuery.refetch()} />
      )}

      {usersQuery.isSuccess && rows.length === 0 && (
        <EmptyState
          title={
            hasActiveFilters ? t("settings.users.noResultsTitle") : t("settings.users.emptyTitle")
          }
          description={
            hasActiveFilters
              ? t("settings.users.noResultsDescription")
              : t("settings.users.emptyDescription")
          }
          action={
            hasActiveFilters ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setSearchInput("");
                  updateUrlState({
                    q: "",
                    active: "all",
                    page: 1,
                    size: DEFAULT_USERS_PAGE_SIZE,
                  });
                }}
              >
                {t("settings.users.clearFilters")}
              </Button>
            ) : (
              <Button type="button" onClick={() => setCreateOpen(true)}>
                {t("settings.users.newUser")}
              </Button>
            )
          }
        />
      )}

      {usersQuery.isSuccess && rows.length > 0 && (
        <div className="space-y-4">
          <div
            role="region"
            aria-label={t("settings.users.tableRegionLabel")}
            tabIndex={0}
            className="relative overflow-x-auto rounded-md border border-border bg-card"
          >
            <table className="w-full border-collapse text-start text-sm">
              <thead className="border-b border-border bg-muted/50 text-xs font-medium uppercase text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-3 text-start">
                    {t("settings.users.columns.displayName")}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start">
                    {t("settings.users.columns.email")}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start">
                    {t("settings.users.columns.status")}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start">
                    {t("settings.users.columns.roles")}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start">
                    {t("settings.users.columns.companies")}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start">
                    {t("settings.users.columns.lastLogin")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((userRow) => {
                  const lastLogin = formatAdminTimestamp(
                    userRow.lastLoginAt,
                    Date.now(),
                    i18n.language,
                  );
                  return (
                    <tr key={userRow.id} className="hover:bg-muted/30">
                      <td className="whitespace-nowrap px-4 py-3 font-medium">
                        <Link
                          to={`/settings/users/${encodeURIComponent(userRow.id)}`}
                          className="text-primary underline-offset-4 hover:underline"
                        >
                          {userRow.displayName}
                        </Link>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                        {userRow.email}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <Badge variant={userRow.isActive ? "default" : "outline"}>
                          {userRow.isActive
                            ? t("settings.users.statusActive")
                            : t("settings.users.statusInactive")}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        {userRow.roles.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {userRow.roles.map((role) => (
                              <Badge key={role} variant="secondary">
                                {role}
                              </Badge>
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            {t("settings.users.noRoles")}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {userRow.companies.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {userRow.companies.map((company) => (
                              <Badge
                                key={company.id}
                                variant={company.isDefault ? "default" : "outline"}
                              >
                                {company.code}
                              </Badge>
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            {t("settings.users.noCompanies")}
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                        {lastLogin ? (
                          <span title={lastLogin.exact} className="relative">
                            <span>{lastLogin.relative}</span>
                            <span className="sr-only">
                              {t("settings.users.exactTimestamp", { value: lastLogin.exact })}
                            </span>
                          </span>
                        ) : (
                          <span>{t("settings.users.neverLoggedIn")}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
            <span>
              {t("settings.users.paginationSummary", {
                from: rangeFrom,
                to: rangeTo,
                total,
              })}
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={state.page <= 1}
                onClick={() => updateUrlState({ ...state, page: Math.max(1, state.page - 1) })}
              >
                {t("settings.users.prevPage")}
              </Button>
              <span>
                {t("settings.users.paginationPage", {
                  page: state.page,
                  totalPages,
                })}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!pageMeta?.hasMore}
                onClick={() => updateUrlState({ ...state, page: state.page + 1 })}
              >
                {t("settings.users.nextPage")}
              </Button>
            </div>
          </div>
        </div>
      )}

      <CreateUserDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        companies={companiesQuery.data ?? []}
        roleSuggestions={roleSuggestions}
      />
    </div>
  );
}
