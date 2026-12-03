import type { PackageInstallRecord } from "@erp/shared";
import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export interface PackageHistoryTableProps {
  records: readonly PackageInstallRecord[];
}

export function PackageHistoryTable({ records }: PackageHistoryTableProps): ReactElement {
  const { t, i18n } = useTranslation();
  const locale = i18n.language === "ar" ? "ar-EG-u-nu-latn" : "en-US";

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("builder.packages.history.title")}</CardTitle>
        <CardDescription>{t("builder.packages.history.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        {records.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("builder.packages.history.empty")}</p>
        ) : (
          <div
            role="region"
            tabIndex={0}
            aria-label={t("builder.packages.history.tableRegionLabel")}
            className="overflow-x-auto rounded-md border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <table className="w-full text-start text-sm">
              <thead className="border-b bg-muted/50 text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 text-start font-medium">
                    {t("builder.packages.history.columns.app")}
                  </th>
                  <th className="px-3 py-2 text-start font-medium">
                    {t("builder.packages.history.columns.version")}
                  </th>
                  <th className="px-3 py-2 text-start font-medium">
                    {t("builder.packages.history.columns.mode")}
                  </th>
                  <th className="px-3 py-2 text-start font-medium">
                    {t("builder.packages.history.columns.checksum")}
                  </th>
                  <th className="px-3 py-2 text-start font-medium">
                    {t("builder.packages.history.columns.installedBy")}
                  </th>
                  <th className="px-3 py-2 text-start font-medium">
                    {t("builder.packages.history.columns.installedAt")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {records.map((rec) => (
                  <tr key={rec.id}>
                    <td className="px-3 py-2 font-mono text-xs">{rec.appApiName}</td>
                    <td className="px-3 py-2 text-xs">
                      {rec.previousVersion
                        ? `${rec.previousVersion} → ${rec.packageVersion}`
                        : rec.packageVersion}
                    </td>
                    <td className="px-3 py-2">
                      <Badge variant={rec.mode === "install" ? "default" : "secondary"}>
                        {t(`builder.packages.modes.${rec.mode}`)}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 font-mono text-xs text-muted-foreground">
                      {rec.checksumSha256.slice(0, 12)}
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {rec.installedByName ??
                        rec.installedBy ??
                        t("builder.packages.history.system")}
                    </td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">
                      {new Intl.DateTimeFormat(locale, {
                        dateStyle: "medium",
                        timeStyle: "short",
                      }).format(new Date(rec.installedAt))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
