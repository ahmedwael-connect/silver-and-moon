import { WEBHOOK_EVENTS, type WebhookDto, type WebhookEvent } from "@erp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Pencil, Plus, RefreshCw, Send, Trash2, Webhook } from "lucide-react";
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
import { ApiError } from "@/lib/errors";
import {
  createWebhook,
  deleteWebhook,
  listWebhooks,
  rotateWebhookSecret,
  testWebhook,
  updateWebhook,
} from "@/lib/api/integrations";
import { queryKeys } from "@/lib/query-keys";
import { validateWebhookForm } from "./integrations-helpers";

export function WebhooksTab(): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<WebhookDto | null>(null);
  const [name, setName] = useState("");
  const [label, setLabel] = useState("");
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState<WebhookEvent[]>(["record.created"]);
  const [enabled, setEnabled] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<WebhookDto | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const webhooksQuery = useQuery({
    queryKey: queryKeys.admin.webhooks(),
    queryFn: listWebhooks,
  });

  const createMutation = useMutation({
    mutationFn: createWebhook,
    onSuccess: async (res) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.admin.webhooks() });
      setEditorOpen(false);
      setRevealedSecret(res.signingSecret);
      setCopiedSecret(false);
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        setFormError(t(`errors.${err.code}`, { defaultValue: err.message }));
      } else {
        setFormError(t("common.unexpectedError"));
      }
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Parameters<typeof updateWebhook>[1] }) =>
      updateWebhook(id, body),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.admin.webhooks() });
      setEditorOpen(false);
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        setFormError(t(`errors.${err.code}`, { defaultValue: err.message }));
      } else {
        setFormError(t("common.unexpectedError"));
      }
    },
  });

  const rotateMutation = useMutation({
    mutationFn: rotateWebhookSecret,
    onSuccess: async (res) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.admin.webhooks() });
      setRevealedSecret(res.signingSecret);
      setCopiedSecret(false);
    },
  });

  const testMutation = useMutation({
    mutationFn: testWebhook,
    onSuccess: (res) => {
      setStatusMessage(t("settings.integrations.webhooks.testEnqueued", { jobId: res.jobId }));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteWebhook,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.admin.webhooks() });
      setDeleteTarget(null);
    },
  });

  const openCreate = (): void => {
    setEditing(null);
    setName("");
    setLabel("");
    setUrl("");
    setEvents(["record.created"]);
    setEnabled(true);
    setFormError(null);
    setEditorOpen(true);
  };

  const openEdit = (wh: WebhookDto): void => {
    setEditing(wh);
    setName(wh.name);
    setLabel(wh.label);
    setUrl(wh.url);
    setEvents(wh.events);
    setEnabled(wh.enabled);
    setFormError(null);
    setEditorOpen(true);
  };

  const toggleEvent = (ev: WebhookEvent): void => {
    setEvents((prev) => (prev.includes(ev) ? prev.filter((e) => e !== ev) : [...prev, ev]));
  };

  const handleSubmit = (e: React.FormEvent): void => {
    e.preventDefault();
    setFormError(null);
    const check = validateWebhookForm({ name, label, url, events });
    if (!check.ok) {
      setFormError(t(check.errorKey));
      return;
    }

    if (editing) {
      updateMutation.mutate({
        id: editing.id,
        body: {
          label: label.trim(),
          url: url.trim(),
          events,
          enabled,
          baseRevision: editing.revision,
        },
      });
    } else {
      createMutation.mutate({
        name: name.trim(),
        label: label.trim(),
        url: url.trim(),
        events,
        enabled,
      });
    }
  };

  const handleCopySecret = async (): Promise<void> => {
    if (!revealedSecret) return;
    try {
      await navigator.clipboard.writeText(revealedSecret);
      setCopiedSecret(true);
    } catch {
      setCopiedSecret(false);
    }
  };

  const webhooks = webhooksQuery.data ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-foreground">
            {t("settings.integrations.webhooks.title")}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t("settings.integrations.webhooks.subtitle")}
          </p>
        </div>
        <Button type="button" onClick={openCreate}>
          <Plus className="me-2 h-4 w-4" aria-hidden="true" />
          {t("settings.integrations.webhooks.createButton")}
        </Button>
      </div>

      {statusMessage ? (
        <div
          role="status"
          className="rounded-md border border-border bg-muted/50 px-4 py-2 text-sm text-foreground"
        >
          {statusMessage}
        </div>
      ) : null}

      {webhooksQuery.isLoading ? (
        <p className="text-sm text-muted-foreground">{t("common.loading")}</p>
      ) : webhooks.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-8 text-center">
          <Webhook className="mx-auto mb-2 h-8 w-8 text-muted-foreground" aria-hidden="true" />
          <p className="font-medium text-foreground">
            {t("settings.integrations.webhooks.emptyTitle")}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("settings.integrations.webhooks.emptyDescription")}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {webhooks.map((wh) => (
            <div
              key={wh.id}
              className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border p-4"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-foreground">{wh.label}</span>
                  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                    {wh.name}
                  </code>
                  <Badge variant={wh.enabled ? "default" : "secondary"}>
                    {wh.enabled
                      ? t("settings.integrations.webhooks.enabled")
                      : t("settings.integrations.webhooks.disabled")}
                  </Badge>
                </div>
                <p className="font-mono text-xs text-muted-foreground">{wh.url}</p>
                <div className="flex flex-wrap gap-1 pt-1">
                  {wh.events.map((ev) => (
                    <Badge key={ev} variant="outline">
                      {ev}
                    </Badge>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => testMutation.mutate(wh.id)}
                  disabled={testMutation.isPending}
                >
                  <Send className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  {t("settings.integrations.webhooks.testButton")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => rotateMutation.mutate(wh.id)}
                  disabled={rotateMutation.isPending}
                >
                  <RefreshCw className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  {t("settings.integrations.webhooks.rotateSecretButton")}
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => openEdit(wh)}>
                  <Pencil className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  {t("common.edit")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setDeleteTarget(wh)}
                >
                  <Trash2 className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  {t("common.delete")}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog open={editorOpen} onOpenChange={setEditorOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editing
                ? t("settings.integrations.webhooks.editDialogTitle")
                : t("settings.integrations.webhooks.createDialogTitle")}
            </DialogTitle>
            <DialogDescription>
              {t("settings.integrations.webhooks.dialogDescription")}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="webhook-name">{t("settings.integrations.webhooks.fieldName")}</Label>
              <Input
                id="webhook-name"
                value={name}
                disabled={editing !== null}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("settings.integrations.webhooks.fieldNamePlaceholder")}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="webhook-label">
                {t("settings.integrations.webhooks.fieldLabel")}
              </Label>
              <Input
                id="webhook-label"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={t("settings.integrations.webhooks.fieldLabelPlaceholder")}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="webhook-url">{t("settings.integrations.webhooks.fieldUrl")}</Label>
              <Input
                id="webhook-url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://hooks.example.com/erp"
              />
            </div>

            <div className="space-y-1.5">
              <span className="text-sm font-medium text-foreground">
                {t("settings.integrations.webhooks.fieldEvents")}
              </span>
              <div className="grid grid-cols-2 gap-2">
                {WEBHOOK_EVENTS.map((ev) => (
                  <label key={ev} className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={events.includes(ev)}
                      onChange={() => toggleEvent(ev)}
                    />
                    <span className="font-mono">{ev}</span>
                  </label>
                ))}
              </div>
            </div>

            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
              />
              <span>{t("settings.integrations.webhooks.fieldEnabled")}</span>
            </label>

            {formError ? (
              <p role="alert" className="text-sm text-destructive">
                {formError}
              </p>
            ) : null}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditorOpen(false)}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" disabled={createMutation.isPending || updateMutation.isPending}>
                {t("common.save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={revealedSecret !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRevealedSecret(null);
            setCopiedSecret(false);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("settings.integrations.webhooks.revealSecretTitle")}</DialogTitle>
            <DialogDescription>
              {t("settings.integrations.webhooks.revealSecretDescription")}
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-2 rounded-md border border-border bg-muted p-3">
            <code
              data-testid="revealed-webhook-secret"
              className="flex-1 break-all font-mono text-xs text-foreground"
            >
              {revealedSecret ?? ""}
            </code>
            <Button type="button" variant="outline" size="sm" onClick={handleCopySecret}>
              {copiedSecret ? (
                <Check className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Copy className="h-4 w-4" aria-hidden="true" />
              )}
              <span className="ms-1.5">{copiedSecret ? t("common.copied") : t("common.copy")}</span>
            </Button>
          </div>
          <DialogFooter>
            <Button
              type="button"
              onClick={() => {
                setRevealedSecret(null);
                setCopiedSecret(false);
              }}
            >
              {t("common.done")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("settings.integrations.webhooks.deleteTitle")}</DialogTitle>
            <DialogDescription>
              {t("settings.integrations.webhooks.deleteDescription", {
                label: deleteTarget?.label ?? "",
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (deleteTarget) {
                  deleteMutation.mutate(deleteTarget.id);
                }
              }}
            >
              {t("common.delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
