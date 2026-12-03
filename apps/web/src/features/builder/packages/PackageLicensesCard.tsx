import { type AppLicenseDto, SmappLicenseTokenSchema } from "@erp/shared";
import { KeyRound, Trash2 } from "lucide-react";
import { type ReactElement, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { deleteAppLicense, upsertAppLicense } from "@/lib/api/packages";
import { getErrorMessage } from "@/lib/errors";

export interface PackageLicenseAppOption {
  id: string;
  apiName: string;
  label: string;
}

export interface PackageLicensesCardProps {
  apps: readonly PackageLicenseAppOption[];
  licenses: readonly AppLicenseDto[];
  onChanged?: () => void;
}

export function PackageLicensesCard({
  apps,
  licenses,
  onChanged,
}: PackageLicensesCardProps): ReactElement {
  const { t, i18n } = useTranslation();
  const locale = i18n.language === "ar" ? "ar-EG-u-nu-latn" : "en-US";
  const [selectedAppId, setSelectedAppId] = useState<string>(apps[0]?.id ?? "");
  const [tokenText, setTokenText] = useState<string>("");
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [removingAppId, setRemovingAppId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedAppId && apps[0]?.id) {
      setSelectedAppId(apps[0].id);
    }
  }, [apps, selectedAppId]);

  async function handleSaveLicense(): Promise<void> {
    if (!selectedAppId) {
      setErrorMsg(t("builder.packages.licenses.appRequired"));
      return;
    }
    let parsedToken;
    try {
      const raw: unknown = JSON.parse(tokenText.trim());
      const validated = SmappLicenseTokenSchema.safeParse(raw);
      if (!validated.success) {
        setErrorMsg(t("builder.packages.licenses.invalidToken"));
        return;
      }
      parsedToken = validated.data;
    } catch {
      setErrorMsg(t("builder.packages.licenses.invalidToken"));
      return;
    }

    setErrorMsg(null);
    setSubmitting(true);
    try {
      const saved = await upsertAppLicense(selectedAppId, { licenseToken: parsedToken });
      toast.success(
        t("builder.packages.licenses.savedToast", {
          app: saved.appApiName,
          licensee: saved.licensee,
        }),
      );
      setTokenText("");
      onChanged?.();
    } catch (err) {
      setErrorMsg(getErrorMessage(t, err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRemove(appId: string): Promise<void> {
    setRemovingAppId(appId);
    setErrorMsg(null);
    try {
      await deleteAppLicense(appId);
      toast.success(t("builder.packages.licenses.removedToast"));
      onChanged?.();
    } catch (err) {
      setErrorMsg(getErrorMessage(t, err));
    } finally {
      setRemovingAppId(null);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("builder.packages.licenses.title")}</CardTitle>
        <CardDescription>{t("builder.packages.licenses.description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 rounded-md border p-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pkg-license-app">{t("builder.packages.licenses.appLabel")}</Label>
              <select
                id="pkg-license-app"
                value={selectedAppId}
                onChange={(e) => setSelectedAppId(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                {apps.length === 0 && (
                  <option value="">{t("builder.packages.export.noApps")}</option>
                )}
                {apps.map((a) => (
                  <option key={a.id} value={a.id}>
                    {t("builder.packages.export.appOption", { label: a.label, apiName: a.apiName })}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="pkg-license-json">{t("builder.packages.licenses.tokenLabel")}</Label>
            <textarea
              id="pkg-license-json"
              data-testid="licenses-card-token-input"
              rows={3}
              value={tokenText}
              onChange={(e) => setTokenText(e.target.value)}
              placeholder={t("builder.packages.import.licenseTokenPlaceholder")}
              className="w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            />
          </div>

          {errorMsg && (
            <p role="alert" className="text-sm text-destructive">
              {errorMsg}
            </p>
          )}

          <div>
            <Button
              type="button"
              size="sm"
              onClick={() => void handleSaveLicense()}
              disabled={submitting || !selectedAppId || !tokenText.trim()}
            >
              <KeyRound className="me-2 h-4 w-4" aria-hidden="true" />
              {submitting
                ? t("builder.packages.licenses.saving")
                : t("builder.packages.licenses.installBtn")}
            </Button>
          </div>
        </div>

        {licenses.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("builder.packages.licenses.empty")}</p>
        ) : (
          <div
            role="region"
            tabIndex={0}
            aria-label={t("builder.packages.licenses.tableRegionLabel")}
            className="overflow-x-auto rounded-md border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <table className="w-full text-start text-sm">
              <thead className="border-b bg-muted/50 text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 text-start font-medium">
                    {t("builder.packages.licenses.columns.app")}
                  </th>
                  <th className="px-3 py-2 text-start font-medium">
                    {t("builder.packages.licenses.columns.licensee")}
                  </th>
                  <th className="px-3 py-2 text-start font-medium">
                    {t("builder.packages.licenses.columns.status")}
                  </th>
                  <th className="px-3 py-2 text-start font-medium">
                    {t("builder.packages.licenses.columns.expiresAt")}
                  </th>
                  <th className="px-3 py-2 text-start font-medium">
                    {t("builder.packages.licenses.columns.maxCompanies")}
                  </th>
                  <th className="px-3 py-2 text-end font-medium">
                    {t("builder.packages.licenses.columns.actions")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {licenses.map((lic) => (
                  <tr key={lic.id}>
                    <td className="px-3 py-2 font-mono text-xs">{lic.appApiName}</td>
                    <td className="px-3 py-2 text-xs">{lic.licensee}</td>
                    <td className="px-3 py-2">
                      <Badge
                        variant={lic.status === "valid" ? "default" : "outline"}
                        className={
                          lic.status !== "valid"
                            ? "border-destructive/50 bg-destructive/10 text-destructive"
                            : undefined
                        }
                      >
                        {t(`builder.packages.licenseStatus.${lic.status}`)}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">
                      {lic.expiresAt
                        ? new Intl.DateTimeFormat(locale, {
                            dateStyle: "medium",
                          }).format(new Date(lic.expiresAt))
                        : t("builder.packages.licenses.perpetual")}
                    </td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">
                      {lic.maxCompanies !== null
                        ? String(lic.maxCompanies)
                        : t("builder.packages.licenses.unlimited")}
                    </td>
                    <td className="px-3 py-2 text-end">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => void handleRemove(lic.appId)}
                        disabled={removingAppId === lic.appId}
                        aria-label={t("builder.packages.licenses.removeAriaLabel", {
                          app: lic.appApiName,
                        })}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" aria-hidden="true" />
                      </Button>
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
