import { useQuery } from "@tanstack/react-query";
import { Download, FileCode2, Search } from "lucide-react";
import { type ReactElement, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fetchMetaOpenApiSpec } from "@/lib/api/integrations";
import { queryKeys } from "@/lib/query-keys";
import { extractOpenApiEndpoints, filterOpenApiEndpoints } from "./integrations-helpers";

export function OpenApiDocsTab(): ReactElement {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");

  const specQuery = useQuery({
    queryKey: queryKeys.meta.openApiSpec(),
    queryFn: fetchMetaOpenApiSpec,
  });

  const endpoints = useMemo(
    () => (specQuery.data ? extractOpenApiEndpoints(specQuery.data) : []),
    [specQuery.data],
  );

  const filtered = useMemo(() => filterOpenApiEndpoints(endpoints, search), [endpoints, search]);

  const handleDownload = (): void => {
    if (!specQuery.data) return;
    const blob = new Blob([JSON.stringify(specQuery.data, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "openapi.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-foreground">
            {t("settings.integrations.openapi.title")}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t("settings.integrations.openapi.subtitle")}
          </p>
        </div>
        <Button type="button" variant="outline" onClick={handleDownload} disabled={!specQuery.data}>
          <Download className="me-2 h-4 w-4" aria-hidden="true" />
          {t("settings.integrations.openapi.downloadButton")}
        </Button>
      </div>

      <div className="relative max-w-md">
        <Search
          className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t("settings.integrations.openapi.searchPlaceholder")}
          aria-label={t("settings.integrations.openapi.searchPlaceholder")}
          className="ps-9"
        />
      </div>

      {specQuery.isLoading ? (
        <p className="text-sm text-muted-foreground">{t("common.loading")}</p>
      ) : filtered.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-8 text-center">
          <FileCode2 className="mx-auto mb-2 h-8 w-8 text-muted-foreground" aria-hidden="true" />
          <p className="font-medium text-foreground">
            {t("settings.integrations.openapi.emptyTitle")}
          </p>
        </div>
      ) : (
        <div
          role="region"
          tabIndex={0}
          aria-label={t("settings.integrations.openapi.title")}
          className="overflow-x-auto rounded-lg border border-border focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <table className="w-full text-start text-sm">
            <thead className="border-b border-border bg-muted/50 text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3 text-start">
                  {t("settings.integrations.openapi.colMethod")}
                </th>
                <th className="px-4 py-3 text-start">
                  {t("settings.integrations.openapi.colPath")}
                </th>
                <th className="px-4 py-3 text-start">
                  {t("settings.integrations.openapi.colSummary")}
                </th>
                <th className="px-4 py-3 text-start">
                  {t("settings.integrations.openapi.colModel")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.map((ep) => (
                <tr key={`${ep.method}:${ep.path}`}>
                  <td className="px-4 py-2.5">
                    <Badge variant="secondary" className="font-mono">
                      {ep.method}
                    </Badge>
                  </td>
                  <td className="px-4 py-2.5">
                    <code className="font-mono text-xs text-foreground">{ep.path}</code>
                  </td>
                  <td className="px-4 py-2.5 text-muted-foreground">{ep.summary}</td>
                  <td className="px-4 py-2.5 text-muted-foreground">{ep.tag}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
