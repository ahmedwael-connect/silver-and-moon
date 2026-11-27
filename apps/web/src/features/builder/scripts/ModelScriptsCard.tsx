import type { MetaOverviewResponseDto } from "@erp/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Code2, Plus } from "lucide-react";
import { type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { listScripts } from "@/lib/api/scripts";
import { queryKeys } from "@/lib/query-keys";
import { CreateScriptDialog } from "./CreateScriptDialog";

export interface ModelScriptsCardProps {
  appId: string;
  modelId: string;
  apps: MetaOverviewResponseDto["apps"];
}

export function ModelScriptsCard({ appId, modelId, apps }: ModelScriptsCardProps): ReactElement {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);

  const scriptsQuery = useQuery({
    queryKey: queryKeys.meta.scripts({ appId, modelId }),
    queryFn: ({ signal }) => listScripts({ appId, modelId, limit: 50, offset: 0 }, signal),
  });

  const scripts = scriptsQuery.data?.data ?? [];

  return (
    <Card data-testid="model-scripts-card">
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <Code2 className="h-4 w-4" aria-hidden="true" />
          <span>{t("builder.scripts.modelCardTitle")}</span>
        </CardTitle>
        <Button type="button" size="sm" variant="outline" onClick={() => setCreateOpen(true)}>
          <Plus className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
          {t("builder.scripts.newButton")}
        </Button>
      </CardHeader>
      <CardContent>
        {scriptsQuery.isPending ? (
          <p className="text-sm text-muted-foreground">{t("common.loading")}</p>
        ) : scripts.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("builder.scripts.modelCardEmpty")}</p>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border">
            {scripts.map((s) => (
              <li
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
              >
                <div className="min-w-0">
                  <Link
                    to={`/builder/scripts/${s.id}`}
                    className="font-medium text-primary hover:underline"
                  >
                    {s.label}
                  </Link>
                  <div dir="ltr" className="font-mono text-xs text-muted-foreground">
                    {s.name}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="secondary">{t(`builder.scripts.triggers.${s.trigger}`)}</Badge>
                  <Badge variant={s.enabled ? "default" : "outline"}>
                    {s.enabled
                      ? t("builder.scripts.enabledBadge")
                      : t("builder.scripts.disabledBadge")}
                  </Badge>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <CreateScriptDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        apps={apps}
        defaultAppId={appId}
        defaultModelId={modelId}
        onCreated={(created) => {
          void queryClient.invalidateQueries({ queryKey: queryKeys.meta.scriptsAll() });
          void navigate(`/builder/scripts/${created.id}`);
        }}
      />
    </Card>
  );
}
