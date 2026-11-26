import type { AdminCompanyDto } from "@erp/shared";
import { useQuery } from "@tanstack/react-query";
import { type ReactElement, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { EmptyState } from "@/components/state/EmptyState";
import { ErrorState } from "@/components/state/ErrorState";
import { PageLoading } from "@/components/state/PageLoading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { fetchCompanyMembers } from "@/lib/api/admin";
import { queryKeys } from "@/lib/query-keys";

const MEMBERS_PAGE_SIZE = 25;

export interface CompanyMembersDrawerProps {
  company: AdminCompanyDto | null;
  onClose: () => void;
}

export function CompanyMembersDrawer({
  company,
  onClose,
}: CompanyMembersDrawerProps): ReactElement {
  const { t } = useTranslation();
  const [page, setPage] = useState(1);

  useEffect(() => {
    setPage(1);
  }, [company?.id]);

  const offset = (page - 1) * MEMBERS_PAGE_SIZE;
  const membersQuery = useQuery({
    queryKey: queryKeys.admin.companyMembers(company?.id ?? "", {
      limit: MEMBERS_PAGE_SIZE,
      offset,
    }),
    queryFn: ({ signal }) =>
      fetchCompanyMembers(
        company?.id ?? "",
        { limit: MEMBERS_PAGE_SIZE, offset, withTotal: true },
        signal,
      ),
    enabled: company !== null,
  });

  const rows = membersQuery.data?.data ?? [];
  const pageMeta = membersQuery.data?.page;
  const total = pageMeta?.total ?? rows.length;
  const rangeFrom = total === 0 ? 0 : offset + 1;
  const rangeTo = Math.min(total, offset + rows.length);

  return (
    <Dialog
      open={company !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {company ? t("settings.companies.members.title", { name: company.name }) : ""}
          </DialogTitle>
          <DialogDescription>{t("settings.companies.members.description")}</DialogDescription>
        </DialogHeader>

        {membersQuery.isPending && <PageLoading />}

        {membersQuery.isError && (
          <ErrorState error={membersQuery.error} onRetry={() => void membersQuery.refetch()} />
        )}

        {membersQuery.isSuccess && rows.length === 0 && (
          <EmptyState
            title={t("settings.companies.members.emptyTitle")}
            description={t("settings.companies.members.emptyDescription")}
          />
        )}

        {membersQuery.isSuccess && rows.length > 0 && (
          <div className="space-y-4">
            <div
              role="region"
              aria-label={t("settings.companies.members.tableRegionLabel")}
              tabIndex={0}
              className="overflow-x-auto rounded-md border border-border"
            >
              <table className="w-full border-collapse text-start text-sm">
                <thead className="border-b border-border bg-muted/50 text-xs font-medium uppercase text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-3 py-2 text-start">
                      {t("settings.companies.members.columns.displayName")}
                    </th>
                    <th scope="col" className="px-3 py-2 text-start">
                      {t("settings.companies.members.columns.email")}
                    </th>
                    <th scope="col" className="px-3 py-2 text-start">
                      {t("settings.companies.members.columns.status")}
                    </th>
                    <th scope="col" className="px-3 py-2 text-start">
                      {t("settings.companies.members.columns.default")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rows.map((member) => (
                    <tr key={member.userId} className="hover:bg-muted/30">
                      <td className="whitespace-nowrap px-3 py-2 font-medium">
                        <Link
                          to={`/settings/users/${encodeURIComponent(member.userId)}`}
                          onClick={onClose}
                          className="text-primary underline-offset-4 hover:underline"
                        >
                          {member.displayName}
                        </Link>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                        {member.email}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">
                        <Badge variant={member.isActive ? "default" : "outline"}>
                          {member.isActive
                            ? t("settings.users.statusActive")
                            : t("settings.users.statusInactive")}
                        </Badge>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">
                        {member.isDefault ? (
                          <Badge variant="secondary">
                            {t("settings.companies.members.defaultBadge")}
                          </Badge>
                        ) : (
                          <span className="text-xs text-muted-foreground">{t("common.no")}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                {t("settings.companies.members.paginationSummary", {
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
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  {t("settings.users.prevPage")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!pageMeta?.hasMore}
                  onClick={() => setPage((p) => p + 1)}
                >
                  {t("settings.users.nextPage")}
                </Button>
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
