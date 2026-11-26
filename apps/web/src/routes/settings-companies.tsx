import type { AdminCompanyDto } from "@erp/shared";
import { useQuery } from "@tanstack/react-query";
import { Pencil, Plus, Users } from "lucide-react";
import { type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { EmptyState } from "@/components/state/EmptyState";
import { ErrorState } from "@/components/state/ErrorState";
import { PageLoading } from "@/components/state/PageLoading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CompanyMembersDrawer } from "@/features/settings/CompanyMembersDrawer";
import { CreateCompanyDialog } from "@/features/settings/CreateCompanyDialog";
import { EditCompanyDialog } from "@/features/settings/EditCompanyDialog";
import { fetchAdminCompanies } from "@/lib/api/admin";
import { queryKeys } from "@/lib/query-keys";

export function SettingsCompaniesPage(): ReactElement {
  const { t } = useTranslation();
  const [createOpen, setCreateOpen] = useState(false);
  const [editingCompany, setEditingCompany] = useState<AdminCompanyDto | null>(null);
  const [membersCompany, setMembersCompany] = useState<AdminCompanyDto | null>(null);

  const companiesQuery = useQuery({
    queryKey: queryKeys.admin.companies(),
    queryFn: ({ signal }) => fetchAdminCompanies(signal),
  });

  const companies = companiesQuery.data ?? [];

  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            {t("settings.companies.heading")}
          </h1>
          <p className="text-sm text-muted-foreground">{t("settings.companies.subtitle")}</p>
        </div>
        <Button type="button" onClick={() => setCreateOpen(true)} data-testid="new-company-btn">
          <Plus className="me-1.5 h-4 w-4" aria-hidden="true" />
          <span>{t("settings.companies.newCompany")}</span>
        </Button>
      </div>

      {companiesQuery.isPending && <PageLoading />}

      {companiesQuery.isError && (
        <ErrorState error={companiesQuery.error} onRetry={() => void companiesQuery.refetch()} />
      )}

      {companiesQuery.isSuccess && companies.length === 0 && (
        <EmptyState
          title={t("settings.companies.emptyTitle")}
          description={t("settings.companies.emptyDescription")}
          action={
            <Button type="button" onClick={() => setCreateOpen(true)}>
              {t("settings.companies.newCompany")}
            </Button>
          }
        />
      )}

      {companiesQuery.isSuccess && companies.length > 0 && (
        <div
          role="region"
          aria-label={t("settings.companies.tableRegionLabel")}
          tabIndex={0}
          className="relative overflow-x-auto rounded-md border border-border bg-card"
        >
          <table className="w-full border-collapse text-start text-sm">
            <thead className="border-b border-border bg-muted/50 text-xs font-medium uppercase text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-3 text-start">
                  {t("settings.companies.columns.code")}
                </th>
                <th scope="col" className="px-4 py-3 text-start">
                  {t("settings.companies.columns.name")}
                </th>
                <th scope="col" className="px-4 py-3 text-start">
                  {t("settings.companies.columns.status")}
                </th>
                <th scope="col" className="px-4 py-3 text-start">
                  {t("settings.companies.columns.members")}
                </th>
                <th scope="col" className="px-4 py-3 text-end">
                  {t("settings.companies.columns.actions")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {companies.map((company) => (
                <tr key={company.id} className="hover:bg-muted/30" data-company-code={company.code}>
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold">
                    {company.code}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 font-medium">{company.name}</td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <Badge variant={company.isActive ? "default" : "outline"}>
                      {company.isActive
                        ? t("settings.companies.statusActive")
                        : t("settings.companies.statusInactive")}
                    </Badge>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                    {company.memberCount}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-end">
                    <div className="inline-flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setMembersCompany(company)}
                      >
                        <Users className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t("settings.companies.membersAction")}</span>
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setEditingCompany(company)}
                      >
                        <Pencil className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t("settings.companies.editAction")}</span>
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <CreateCompanyDialog open={createOpen} onOpenChange={setCreateOpen} />
      <EditCompanyDialog company={editingCompany} onClose={() => setEditingCompany(null)} />
      <CompanyMembersDrawer company={membersCompany} onClose={() => setMembersCompany(null)} />
    </div>
  );
}
