import { canonicalizeSmappJson, SEMVER_PATTERN } from "@erp/shared";
import { Download } from "lucide-react";
import { type ReactElement, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { exportAppPackage } from "@/lib/api/packages";
import { getErrorMessage } from "@/lib/errors";

export interface PackageExportAppOption {
  id: string;
  apiName: string;
  label: string;
}

export interface PackageExportCardProps {
  apps: readonly PackageExportAppOption[];
  onExported?: () => void;
}

export function PackageExportCard({ apps, onExported }: PackageExportCardProps): ReactElement {
  const { t } = useTranslation();
  const [selectedAppId, setSelectedAppId] = useState<string>(apps[0]?.id ?? "");
  const [version, setVersion] = useState<string>("1.0.0");
  const [description, setDescription] = useState<string>("");
  const [author, setAuthor] = useState<string>("");
  const [includePermissions, setIncludePermissions] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedAppId && apps[0]?.id) {
      setSelectedAppId(apps[0].id);
    }
  }, [apps, selectedAppId]);

  async function handleExport(): Promise<void> {
    if (!selectedAppId) {
      setErrorMsg(t("builder.packages.export.appRequired"));
      return;
    }
    const trimmedVersion = version.trim();
    if (!SEMVER_PATTERN.test(trimmedVersion)) {
      setErrorMsg(t("builder.packages.export.invalidSemver"));
      return;
    }
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await exportAppPackage(selectedAppId, {
        version: trimmedVersion,
        ...(description.trim() ? { description: description.trim() } : {}),
        ...(author.trim() ? { author: author.trim() } : {}),
        includePermissions,
      });
      const content = canonicalizeSmappJson(res.package);
      const blob = new Blob([content], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = res.fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast.success(
        t("builder.packages.export.successToast", {
          fileName: res.fileName,
        }),
      );
      onExported?.();
    } catch (err) {
      setErrorMsg(getErrorMessage(t, err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("builder.packages.export.title")}</CardTitle>
        <CardDescription>{t("builder.packages.export.description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="pkg-export-app">{t("builder.packages.export.appLabel")}</Label>
            <select
              id="pkg-export-app"
              value={selectedAppId}
              onChange={(e) => setSelectedAppId(e.target.value)}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              {apps.length === 0 && <option value="">{t("builder.packages.export.noApps")}</option>}
              {apps.map((a) => (
                <option key={a.id} value={a.id}>
                  {t("builder.packages.export.appOption", {
                    label: a.label,
                    apiName: a.apiName,
                  })}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="pkg-export-version">{t("builder.packages.export.versionLabel")}</Label>
            <Input
              id="pkg-export-version"
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              placeholder="1.0.0"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="pkg-export-author">{t("builder.packages.export.authorLabel")}</Label>
            <Input
              id="pkg-export-author"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              placeholder={t("builder.packages.export.authorPlaceholder")}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="pkg-export-desc">{t("builder.packages.export.descriptionLabel")}</Label>
            <Input
              id="pkg-export-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("builder.packages.export.descriptionPlaceholder")}
            />
          </div>
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={includePermissions}
            onChange={(e) => setIncludePermissions(e.target.checked)}
            className="h-4 w-4 rounded border-input"
          />
          <span>{t("builder.packages.export.includePermissions")}</span>
        </label>

        {errorMsg && (
          <p role="alert" className="text-sm text-destructive">
            {errorMsg}
          </p>
        )}

        <Button
          type="button"
          onClick={() => void handleExport()}
          disabled={submitting || apps.length === 0}
        >
          <Download className="me-2 h-4 w-4" aria-hidden="true" />
          {submitting
            ? t("builder.packages.export.submitting")
            : t("builder.packages.export.submit")}
        </Button>
      </CardContent>
    </Card>
  );
}
