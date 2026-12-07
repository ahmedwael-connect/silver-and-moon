import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Globe, KeyRound, Plus, RefreshCw, Trash2 } from "lucide-react";
import { type FormEvent, type ReactElement, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../../components/ui/card";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { ApiError } from "@/lib/errors";
import {
  addAppHttpAllowlistEntry,
  deleteAppHttpAllowlistEntry,
  deleteAppSecret,
  listAppHttpAllowlist,
  listAppSecrets,
  upsertAppSecret,
} from "../../lib/api/scripts";

export interface AppIntegrationsCardProps {
  appId: string;
}

export function AppIntegrationsCard({ appId }: AppIntegrationsCardProps): ReactElement {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();

  const [secretName, setSecretName] = useState("");
  const [secretValue, setSecretValue] = useState("");
  const [secretError, setSecretError] = useState<string | null>(null);
  const secretValueInputRef = useRef<HTMLInputElement | null>(null);

  const [hostname, setHostname] = useState("");
  const [description, setDescription] = useState("");
  const [allowlistError, setAllowlistError] = useState<string | null>(null);

  const secretsQuery = useQuery({
    queryKey: ["meta", "apps", appId, "secrets"],
    queryFn: ({ signal }) => listAppSecrets(appId, signal),
  });

  const allowlistQuery = useQuery({
    queryKey: ["meta", "apps", appId, "http-allowlist"],
    queryFn: ({ signal }) => listAppHttpAllowlist(appId, signal),
  });

  const upsertSecretMutation = useMutation({
    mutationFn: () => upsertAppSecret(appId, { name: secretName.trim(), value: secretValue }),
    onSuccess: () => {
      setSecretName("");
      setSecretValue("");
      setSecretError(null);
      void queryClient.invalidateQueries({ queryKey: ["meta", "apps", appId, "secrets"] });
      toast.success(t("builder.integrations.secretSaved"));
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        setSecretError(t(`errors.${err.code}`, { defaultValue: err.message }));
      } else {
        setSecretError(t("errors.UNKNOWN"));
      }
    },
  });

  const deleteSecretMutation = useMutation({
    mutationFn: (name: string) => deleteAppSecret(appId, name),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["meta", "apps", appId, "secrets"] });
      toast.success(t("builder.integrations.secretDeleted"));
    },
    onError: (err) => {
      toast.error(
        err instanceof ApiError
          ? t(`errors.${err.code}`, { defaultValue: err.message })
          : t("errors.UNKNOWN"),
      );
    },
  });

  const addAllowlistMutation = useMutation({
    mutationFn: () =>
      addAppHttpAllowlistEntry(appId, {
        hostname: hostname.trim(),
        description: description.trim() ? description.trim() : null,
      }),
    onSuccess: () => {
      setHostname("");
      setDescription("");
      setAllowlistError(null);
      void queryClient.invalidateQueries({ queryKey: ["meta", "apps", appId, "http-allowlist"] });
      toast.success(t("builder.integrations.allowlistAdded"));
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        setAllowlistError(t(`errors.${err.code}`, { defaultValue: err.message }));
      } else {
        setAllowlistError(t("errors.UNKNOWN"));
      }
    },
  });

  const deleteAllowlistMutation = useMutation({
    mutationFn: (entryId: string) => deleteAppHttpAllowlistEntry(appId, entryId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["meta", "apps", appId, "http-allowlist"] });
      toast.success(t("builder.integrations.allowlistDeleted"));
    },
    onError: (err) => {
      toast.error(
        err instanceof ApiError
          ? t(`errors.${err.code}`, { defaultValue: err.message })
          : t("errors.UNKNOWN"),
      );
    },
  });

  const handleSecretSubmit = (e: FormEvent): void => {
    e.preventDefault();
    setSecretError(null);
    if (!secretName.trim() || !secretValue) {
      setSecretError(t("builder.integrations.secretFieldsRequired"));
      return;
    }
    upsertSecretMutation.mutate();
  };

  const handleAllowlistSubmit = (e: FormEvent): void => {
    e.preventDefault();
    setAllowlistError(null);
    if (!hostname.trim()) {
      setAllowlistError(t("builder.integrations.hostnameRequired"));
      return;
    }
    addAllowlistMutation.mutate();
  };

  const formatDate = (iso: string): string => {
    try {
      return new Intl.DateTimeFormat(i18n.language === "ar" ? "ar-EG-u-nu-latn" : "en-US", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(iso));
    } catch {
      return iso;
    }
  };

  const secrets = secretsQuery.data ?? [];
  const allowlist = allowlistQuery.data ?? [];

  return (
    <Card data-testid="app-integrations-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <KeyRound className="h-5 w-5 text-muted-foreground" />
          <span>{t("builder.integrations.title")}</span>
        </CardTitle>
        <CardDescription>{t("builder.integrations.description")}</CardDescription>
      </CardHeader>
      <CardContent className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* App Secrets (Write-only) */}
        <section className="space-y-4">
          <div className="space-y-1">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <KeyRound className="h-4 w-4 text-muted-foreground" />
              <span>{t("builder.integrations.secretsTitle")}</span>
            </h3>
            <p className="text-xs text-muted-foreground">
              {t("builder.integrations.secretsDescription")}
            </p>
          </div>

          <form onSubmit={handleSecretSubmit} className="space-y-3 rounded-md border p-3">
            {secretError && (
              <p
                role="alert"
                className="rounded-md border border-destructive/50 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive"
              >
                {secretError}
              </p>
            )}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="app-secret-name" className="text-xs">
                  {t("builder.integrations.secretNameLabel")}
                </Label>
                <Input
                  id="app-secret-name"
                  data-testid="secret-name-input"
                  value={secretName}
                  onChange={(e) => setSecretName(e.target.value)}
                  placeholder={t("builder.integrations.secretNamePlaceholder")}
                  className="font-mono text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="app-secret-value" className="text-xs">
                  {t("builder.integrations.secretValueLabel")}
                </Label>
                <Input
                  ref={secretValueInputRef}
                  id="app-secret-value"
                  data-testid="secret-value-input"
                  type="password"
                  autoComplete="new-password"
                  value={secretValue}
                  onChange={(e) => setSecretValue(e.target.value)}
                  placeholder={t("builder.integrations.secretValuePlaceholder")}
                  className="text-xs"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <Button
                type="submit"
                size="sm"
                data-testid="save-secret-btn"
                disabled={upsertSecretMutation.isPending}
              >
                <Plus className="me-1.5 h-3.5 w-3.5" />
                {t("builder.integrations.saveSecret")}
              </Button>
            </div>
          </form>

          {secrets.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t("builder.integrations.noSecrets")}</p>
          ) : (
            <div
              role="region"
              tabIndex={0}
              aria-label={t("builder.integrations.secretsTitle")}
              className="overflow-x-auto rounded-md border"
            >
              <table className="w-full text-xs">
                <thead className="border-b bg-muted/40">
                  <tr>
                    <th className="px-3 py-2 text-start font-medium">
                      {t("builder.integrations.secretNameLabel")}
                    </th>
                    <th className="px-3 py-2 text-start font-medium">
                      {t("builder.integrations.secretValueLabel")}
                    </th>
                    <th className="px-3 py-2 text-start font-medium">
                      {t("builder.integrations.updatedLabel")}
                    </th>
                    <th className="px-3 py-2 text-end font-medium">{t("common.actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {secrets.map((secret) => (
                    <tr key={secret.id} data-testid={`secret-row-${secret.name}`}>
                      <td className="px-3 py-2 font-mono font-medium">{secret.name}</td>
                      <td className="px-3 py-2">
                        <Badge variant="secondary" className="font-mono">
                          {t("builder.integrations.maskedValue")}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">
                        {formatDate(secret.updatedAt)}
                      </td>
                      <td className="px-3 py-2 text-end">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            data-testid={`rotate-secret-${secret.name}`}
                            aria-label={t("builder.integrations.rotateSecret", {
                              name: secret.name,
                            })}
                            onClick={() => {
                              setSecretName(secret.name);
                              setSecretValue("");
                              secretValueInputRef.current?.focus();
                            }}
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            data-testid={`delete-secret-${secret.name}`}
                            aria-label={t("builder.integrations.deleteSecret", {
                              name: secret.name,
                            })}
                            disabled={deleteSecretMutation.isPending}
                            onClick={() => deleteSecretMutation.mutate(secret.name)}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-destructive" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* HTTP Allowlist */}
        <section className="space-y-4">
          <div className="space-y-1">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <Globe className="h-4 w-4 text-muted-foreground" />
              <span>{t("builder.integrations.allowlistTitle")}</span>
            </h3>
            <p className="text-xs text-muted-foreground">
              {t("builder.integrations.allowlistDescription")}
            </p>
          </div>

          <form onSubmit={handleAllowlistSubmit} className="space-y-3 rounded-md border p-3">
            {allowlistError && (
              <p
                role="alert"
                className="rounded-md border border-destructive/50 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive"
              >
                {allowlistError}
              </p>
            )}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="allowlist-hostname" className="text-xs">
                  {t("builder.integrations.hostnameLabel")}
                </Label>
                <Input
                  id="allowlist-hostname"
                  data-testid="allowlist-hostname-input"
                  value={hostname}
                  onChange={(e) => setHostname(e.target.value)}
                  placeholder={t("builder.integrations.hostnamePlaceholder")}
                  className="font-mono text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="allowlist-description" className="text-xs">
                  {t("builder.integrations.descriptionLabel")}
                </Label>
                <Input
                  id="allowlist-description"
                  data-testid="allowlist-description-input"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={t("builder.integrations.descriptionPlaceholder")}
                  className="text-xs"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <Button
                type="submit"
                size="sm"
                data-testid="add-allowlist-btn"
                disabled={addAllowlistMutation.isPending}
              >
                <Plus className="me-1.5 h-3.5 w-3.5" />
                {t("builder.integrations.addHostname")}
              </Button>
            </div>
          </form>

          {allowlist.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t("builder.integrations.noAllowlist")}</p>
          ) : (
            <div
              role="region"
              tabIndex={0}
              aria-label={t("builder.integrations.allowlistTitle")}
              className="overflow-x-auto rounded-md border"
            >
              <table className="w-full text-xs">
                <thead className="border-b bg-muted/40">
                  <tr>
                    <th className="px-3 py-2 text-start font-medium">
                      {t("builder.integrations.hostnameLabel")}
                    </th>
                    <th className="px-3 py-2 text-start font-medium">
                      {t("builder.integrations.descriptionLabel")}
                    </th>
                    <th className="px-3 py-2 text-end font-medium">{t("common.actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {allowlist.map((entry) => (
                    <tr key={entry.id} data-testid={`allowlist-row-${entry.hostname}`}>
                      <td className="px-3 py-2 font-mono font-medium">{entry.hostname}</td>
                      <td className="px-3 py-2 text-muted-foreground">
                        {entry.description ?? "—"}
                      </td>
                      <td className="px-3 py-2 text-end">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          data-testid={`delete-allowlist-${entry.hostname}`}
                          aria-label={t("builder.integrations.deleteHostname", {
                            hostname: entry.hostname,
                          })}
                          disabled={deleteAllowlistMutation.isPending}
                          onClick={() => deleteAllowlistMutation.mutate(entry.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-destructive" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </CardContent>
    </Card>
  );
}
