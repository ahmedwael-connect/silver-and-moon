import { API_KEY_SCOPES, type ApiKeyDto, type ApiKeyScope } from "@erp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, KeyRound, Plus, ShieldOff } from "lucide-react";
import { type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fetchAdminUsers } from "@/lib/api/admin";
import { ApiError } from "@/lib/errors";
import { createApiKey, listApiKeys, revokeApiKey } from "@/lib/api/integrations";
import { formatDateTime } from "@/features/records/format";
import { queryKeys } from "@/lib/query-keys";
import { getApiKeyStatus } from "./integrations-helpers";

export function ApiKeysTab(): ReactElement {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();

  const [createOpen, setCreateOpen] = useState(false);
  const [userId, setUserId] = useState("");
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<ApiKeyScope[]>(["read", "write"]);
  const [expiresAt, setExpiresAt] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<ApiKeyDto | null>(null);

  const keysQuery = useQuery({
    queryKey: queryKeys.admin.apiKeys(),
    queryFn: listApiKeys,
  });

  const usersQuery = useQuery({
    queryKey: queryKeys.admin.users({ limit: 100 }),
    queryFn: () => fetchAdminUsers({ limit: 100, offset: 0 }),
  });

  const createMutation = useMutation({
    mutationFn: createApiKey,
    onSuccess: async (res) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.admin.apiKeys() });
      setCreateOpen(false);
      setName("");
      setScopes(["read", "write"]);
      setExpiresAt("");
      setFormError(null);
      setRevealedKey(res.plainKey);
      setCopied(false);
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        setFormError(t(`errors.${err.code}`, { defaultValue: err.message }));
      } else {
        setFormError(t("common.unexpectedError"));
      }
    },
  });

  const revokeMutation = useMutation({
    mutationFn: (keyId: string) => revokeApiKey(keyId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.admin.apiKeys() });
      setRevokeTarget(null);
    },
  });

  const users = usersQuery.data?.data ?? [];
  const effectiveUserId = userId || (users[0]?.id ?? "");

  const toggleScope = (scope: ApiKeyScope): void => {
    setScopes((prev) => {
      if (prev.includes(scope)) {
        return prev.length > 1 ? prev.filter((s) => s !== scope) : prev;
      }
      return [...prev, scope];
    });
  };

  const handleCreateSubmit = (e: React.FormEvent): void => {
    e.preventDefault();
    setFormError(null);
    if (!effectiveUserId) {
      setFormError(t("settings.integrations.apiKeys.validation.userRequired"));
      return;
    }
    if (!name.trim()) {
      setFormError(t("settings.integrations.apiKeys.validation.nameRequired"));
      return;
    }
    const isoExpires = expiresAt.trim() ? new Date(expiresAt).toISOString() : null;
    createMutation.mutate({
      userId: effectiveUserId,
      name: name.trim(),
      scopes,
      expiresAt: isoExpires,
    });
  };

  const handleCopyPlainKey = async (): Promise<void> => {
    if (!revealedKey) return;
    try {
      await navigator.clipboard.writeText(revealedKey);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const keys = keysQuery.data ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-foreground">
            {t("settings.integrations.apiKeys.title")}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t("settings.integrations.apiKeys.subtitle")}
          </p>
        </div>
        <Button type="button" onClick={() => setCreateOpen(true)}>
          <Plus className="me-2 h-4 w-4" aria-hidden="true" />
          {t("settings.integrations.apiKeys.createButton")}
        </Button>
      </div>

      {keysQuery.isLoading ? (
        <p className="text-sm text-muted-foreground">{t("common.loading")}</p>
      ) : keys.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-8 text-center">
          <KeyRound className="mx-auto mb-2 h-8 w-8 text-muted-foreground" aria-hidden="true" />
          <p className="font-medium text-foreground">
            {t("settings.integrations.apiKeys.emptyTitle")}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("settings.integrations.apiKeys.emptyDescription")}
          </p>
        </div>
      ) : (
        <div
          role="region"
          tabIndex={0}
          aria-label={t("settings.integrations.apiKeys.title")}
          className="overflow-x-auto rounded-lg border border-border focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <table className="w-full text-start text-sm">
            <thead className="border-b border-border bg-muted/50 text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3 text-start">
                  {t("settings.integrations.apiKeys.colName")}
                </th>
                <th className="px-4 py-3 text-start">
                  {t("settings.integrations.apiKeys.colPrefix")}
                </th>
                <th className="px-4 py-3 text-start">
                  {t("settings.integrations.apiKeys.colUser")}
                </th>
                <th className="px-4 py-3 text-start">
                  {t("settings.integrations.apiKeys.colScopes")}
                </th>
                <th className="px-4 py-3 text-start">
                  {t("settings.integrations.apiKeys.colStatus")}
                </th>
                <th className="px-4 py-3 text-start">
                  {t("settings.integrations.apiKeys.colLastUsed")}
                </th>
                <th className="px-4 py-3 text-end">{t("common.actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {keys.map((key) => {
                const status = getApiKeyStatus(key);
                return (
                  <tr key={key.id}>
                    <td className="px-4 py-3 font-medium text-foreground">{key.name}</td>
                    <td className="px-4 py-3">
                      <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
                        {key.keyPrefix}
                      </code>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {key.userDisplayName ?? key.userEmail ?? key.userId}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {key.scopes.map((s) => (
                          <Badge key={s} variant="secondary">
                            {t(`settings.integrations.apiKeys.scope.${s}`)}
                          </Badge>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={status === "active" ? "default" : "outline"}
                        className={
                          status === "revoked" ? "border-destructive text-destructive" : undefined
                        }
                      >
                        {t(`settings.integrations.apiKeys.status.${status}`)}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {key.lastUsedAt
                        ? formatDateTime(key.lastUsedAt, undefined, i18n.language).localText
                        : t("settings.integrations.apiKeys.neverUsed")}
                    </td>
                    <td className="px-4 py-3 text-end">
                      {status !== "revoked" ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setRevokeTarget(key)}
                        >
                          <ShieldOff className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                          {t("settings.integrations.apiKeys.revokeButton")}
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("settings.integrations.apiKeys.createDialogTitle")}</DialogTitle>
            <DialogDescription>
              {t("settings.integrations.apiKeys.createDialogDescription")}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="api-key-user">{t("settings.integrations.apiKeys.fieldUser")}</Label>
              <select
                id="api-key-user"
                value={effectiveUserId}
                onChange={(e) => setUserId(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
              >
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {t("settings.integrations.apiKeys.userOption", {
                      name: u.displayName,
                      email: u.email,
                    })}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="api-key-name">{t("settings.integrations.apiKeys.fieldName")}</Label>
              <Input
                id="api-key-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("settings.integrations.apiKeys.fieldNamePlaceholder")}
              />
            </div>

            <div className="space-y-1.5">
              <span className="text-sm font-medium text-foreground">
                {t("settings.integrations.apiKeys.fieldScopes")}
              </span>
              <div className="flex gap-4">
                {API_KEY_SCOPES.map((s) => (
                  <label key={s} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={scopes.includes(s)}
                      onChange={() => toggleScope(s)}
                    />
                    <span>{t(`settings.integrations.apiKeys.scope.${s}`)}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="api-key-expires">
                {t("settings.integrations.apiKeys.fieldExpiresAt")}
              </Label>
              <Input
                id="api-key-expires"
                type="datetime-local"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
              />
            </div>

            {formError ? (
              <p role="alert" className="text-sm text-destructive">
                {formError}
              </p>
            ) : null}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending ? t("common.saving") : t("common.create")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={revealedKey !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRevealedKey(null);
            setCopied(false);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("settings.integrations.apiKeys.revealTitle")}</DialogTitle>
            <DialogDescription>
              {t("settings.integrations.apiKeys.revealDescription")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="flex items-center gap-2 rounded-md border border-border bg-muted p-3">
              <code
                data-testid="revealed-api-key"
                className="flex-1 break-all font-mono text-xs text-foreground"
              >
                {revealedKey ?? ""}
              </code>
              <Button type="button" variant="outline" size="sm" onClick={handleCopyPlainKey}>
                {copied ? (
                  <Check className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Copy className="h-4 w-4" aria-hidden="true" />
                )}
                <span className="ms-1.5">{copied ? t("common.copied") : t("common.copy")}</span>
              </Button>
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              onClick={() => {
                setRevealedKey(null);
                setCopied(false);
              }}
            >
              {t("common.done")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={revokeTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRevokeTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("settings.integrations.apiKeys.revokeTitle")}</DialogTitle>
            <DialogDescription>
              {t("settings.integrations.apiKeys.revokeDescription", {
                name: revokeTarget?.name ?? "",
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRevokeTarget(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={revokeMutation.isPending}
              onClick={() => {
                if (revokeTarget) {
                  revokeMutation.mutate(revokeTarget.id);
                }
              }}
            >
              {t("settings.integrations.apiKeys.revokeButton")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
