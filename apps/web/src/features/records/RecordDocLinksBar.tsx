import { useQuery } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { listRecordDocLinks } from "@/lib/api/doc-conversions";

export interface RecordDocLinksBarProps {
  companyCode: string;
  companyId: string | null;
  appApiName: string;
  modelApiName: string;
  recordId: string;
}

function formatDocLinkLabel(link: { modelLabel: string; recordId: string }): string {
  return `${link.modelLabel} (${link.recordId.slice(0, 8)})`;
}

export function RecordDocLinksBar({
  companyCode,
  companyId,
  appApiName,
  modelApiName,
  recordId,
}: RecordDocLinksBarProps): ReactElement | null {
  const { t } = useTranslation();

  const linksQuery = useQuery({
    queryKey: ["data", companyCode, appApiName, modelApiName, recordId, "doc-links"],
    queryFn: ({ signal }) =>
      listRecordDocLinks(
        {
          companyId,
          app: appApiName,
          model: modelApiName,
          recordId,
        },
        signal,
      ),
    enabled: recordId.length > 0,
  });

  const incoming = linksQuery.data?.incoming ?? [];
  const outgoing = linksQuery.data?.outgoing ?? [];

  if (incoming.length === 0 && outgoing.length === 0) {
    return null;
  }

  return (
    <div
      data-testid="record-doc-links-bar"
      className="flex flex-col gap-2 rounded-md border border-border bg-muted/40 px-4 py-3 text-sm"
    >
      {incoming.length > 0 && (
        <div className="flex flex-wrap items-center gap-2" data-testid="doc-links-incoming">
          <ArrowDownLeft className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="font-medium text-muted-foreground">
            {t("records.docConversions.createdFrom")}
          </span>
          {incoming.map((link) => (
            <Link
              key={link.id}
              to={`/c/${companyCode}/apps/${link.appApiName}/${link.modelApiName}/${link.recordId}`}
              data-testid={`doc-link-incoming-${link.id}`}
              className="rounded-md border border-border bg-background px-2 py-0.5 text-xs font-medium text-foreground underline-offset-4 hover:underline"
            >
              {formatDocLinkLabel(link)}
            </Link>
          ))}
        </div>
      )}

      {outgoing.length > 0 && (
        <div className="flex flex-wrap items-center gap-2" data-testid="doc-links-outgoing">
          <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="font-medium text-muted-foreground">
            {t("records.docConversions.created")}
          </span>
          {outgoing.map((link) => (
            <Link
              key={link.id}
              to={`/c/${companyCode}/apps/${link.appApiName}/${link.modelApiName}/${link.recordId}`}
              data-testid={`doc-link-outgoing-${link.id}`}
              className="rounded-md border border-border bg-background px-2 py-0.5 text-xs font-medium text-foreground underline-offset-4 hover:underline"
            >
              {formatDocLinkLabel(link)}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
