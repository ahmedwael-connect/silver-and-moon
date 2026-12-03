import type { SmappPackage, StarterAppSummary } from "@erp/shared";
import { CheckCircle2, Lock, PackagePlus, RefreshCw, Sparkles } from "lucide-react";
import { type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getStarterAppPackage } from "@/lib/api/packages";
import { getErrorMessage } from "@/lib/errors";

export interface StarterAppsCardProps {
  starters: StarterAppSummary[];
  onSelectPackage: (pkg: SmappPackage, fileName: string) => void;
}

export function StarterAppsCard({ starters, onSelectPackage }: StarterAppsCardProps): ReactElement {
  const { t } = useTranslation();
  const [loadingApiName, setLoadingApiName] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const installedSet = new Set(
    starters.filter((s) => s.installedVersion !== null).map((s) => s.apiName),
  );

  async function handleSelect(item: StarterAppSummary): Promise<void> {
    setLoadingApiName(item.apiName);
    setErrorMsg(null);
    try {
      const pkg = await getStarterAppPackage(item.apiName);
      onSelectPackage(pkg, `${item.apiName}-${item.version}.smapp`);
    } catch (err) {
      setErrorMsg(getErrorMessage(t, err));
    } finally {
      setLoadingApiName(null);
    }
  }

  return (
    <Card data-testid="starter-apps-card">
      <CardHeader>
        <div className="flex items-center gap-2">
          <Sparkles className="h-5 w-5 text-primary" aria-hidden="true" />
          <CardTitle>{t("builder.packages.starters.title")}</CardTitle>
        </div>
        <CardDescription>{t("builder.packages.starters.description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {errorMsg ? (
          <p className="text-sm text-destructive" role="alert">
            {errorMsg}
          </p>
        ) : null}

        {starters.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("builder.packages.starters.empty")}</p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {starters.map((item) => {
              const missingDeps = item.dependencies
                .map((d) => d.appApiName)
                .filter((dep) => !installedSet.has(dep));
              const isBlockedByDeps = missingDeps.length > 0 && item.installedVersion === null;
              const isInstalled = item.installedVersion !== null;
              const isLoading = loadingApiName === item.apiName;

              return (
                <div
                  key={item.apiName}
                  data-testid={`starter-app-${item.apiName}`}
                  className="flex flex-col justify-between gap-4 rounded-lg border bg-card p-4"
                >
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-semibold">{item.label}</h3>
                        <Badge variant="outline">
                          {t("builder.packages.starters.versionBadge", { version: item.version })}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {item.isLocked ? (
                          <Badge variant="secondary">
                            <Lock className="me-1 h-3 w-3" aria-hidden="true" />
                            {t("builder.packages.lockedBadge")}
                          </Badge>
                        ) : null}
                        {isInstalled ? (
                          <Badge variant="default" className="bg-emerald-700 text-white">
                            <CheckCircle2 className="me-1 h-3 w-3" aria-hidden="true" />
                            {t("builder.packages.starters.installedBadge", {
                              version: item.installedVersion ?? item.version,
                            })}
                          </Badge>
                        ) : (
                          <Badge variant="secondary">
                            {t("builder.packages.starters.notInstalledBadge")}
                          </Badge>
                        )}
                      </div>
                    </div>

                    {item.description ? (
                      <p className="text-sm text-muted-foreground">{item.description}</p>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                      <span>
                        {t("builder.packages.starters.modelCount", { count: item.modelCount })}
                      </span>
                      {item.dependencies.length > 0 ? (
                        <span>
                          {t("builder.packages.starters.dependsOn", {
                            deps: item.dependencies.map((d) => d.appApiName).join(", "),
                          })}
                        </span>
                      ) : null}
                    </div>

                    {isBlockedByDeps ? (
                      <p className="text-xs text-amber-700 dark:text-amber-400">
                        {t("builder.packages.starters.missingDependencyHint", {
                          deps: missingDeps.join(", "),
                        })}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex justify-end">
                    <Button
                      type="button"
                      size="sm"
                      variant={isInstalled ? "outline" : "default"}
                      disabled={isBlockedByDeps || isLoading}
                      onClick={() => void handleSelect(item)}
                      data-testid={`starter-install-${item.apiName}`}
                    >
                      {isInstalled ? (
                        <RefreshCw className="me-2 h-4 w-4" aria-hidden="true" />
                      ) : (
                        <PackagePlus className="me-2 h-4 w-4" aria-hidden="true" />
                      )}
                      {isLoading
                        ? t("common.loading")
                        : isInstalled
                          ? t("builder.packages.starters.resyncAction")
                          : t("builder.packages.starters.planInstallAction")}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
