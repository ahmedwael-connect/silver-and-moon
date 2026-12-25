import {
  type CatalogPrintTemplate,
  PORTAL_LINK_DEFAULT_EXPIRY_DAYS,
  PORTAL_LINK_MAX_EXPIRY_DAYS,
  type PortalLang,
  type PortalLinkDto,
} from "@erp/shared";
import { Check, Copy, Link2, Trash2 } from "lucide-react";
import { type FormEvent, type ReactElement, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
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
import { createPortalLink, listPortalLinks, revokePortalLink } from "@/lib/api/portal";
import { ApiError } from "@/lib/errors";

interface SharePortalLinkDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string | null;
  appApiName: string;
  modelApiName: string;
  recordId: string;
  templates: readonly CatalogPrintTemplate[];
}

function formatDate(iso: string, locale: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(date);
}

function isExpired(iso: string): boolean {
  const time = new Date(iso).getTime();
  return Number.isFinite(time) && time <= Date.now();
}

export function SharePortalLinkDialog({
  open,
  onOpenChange,
  companyId,
  appApiName,
  modelApiName,
  recordId,
  templates,
}: SharePortalLinkDialogProps): ReactElement {
  const { t, i18n } = useTranslation();
  const defaultLang: PortalLang = i18n.language === "ar" ? "ar" : "en";

  const [links, setLinks] = useState<PortalLinkDto[]>([]);
  const [loadingLinks, setLoadingLinks] = useState(false);
  const [printTemplateName, setPrintTemplateName] = useState<string>(templates[0]?.name ?? "");
  const [lang, setLang] = useState<PortalLang>(defaultLang);
  const [expiresInDays, setExpiresInDays] = useState<string>(
    String(PORTAL_LINK_DEFAULT_EXPIRY_DAYS),
  );
  const [allowAction, setAllowAction] = useState(false);
  const [approveTransition, setApproveTransition] = useState("");
  const [rejectTransition, setRejectTransition] = useState("");
  const [creating, setCreating] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [generatedUrl, setGeneratedUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    setError(null);
    setGeneratedUrl(null);
    setCopied(false);
    setLang(defaultLang);
    setPrintTemplateName((prev) =>
      prev && templates.some((tpl) => tpl.name === prev) ? prev : (templates[0]?.name ?? ""),
    );

    const controller = new AbortController();
    setLoadingLinks(true);
    void listPortalLinks({
      companyId,
      app: appApiName,
      model: modelApiName,
      recordId,
      signal: controller.signal,
    })
      .then((res) => {
        if (!controller.signal.aborted) {
          setLinks(res.data);
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setLinks([]);
          setError(
            err instanceof ApiError
              ? t(`errors.${err.code}`, { defaultValue: err.message })
              : t("records.portal.errors.loadFailed"),
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingLinks(false);
        }
      });

    return () => controller.abort();
  }, [open, companyId, appApiName, modelApiName, recordId, templates, defaultLang, t]);

  const handleCreate = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!printTemplateName) {
      return;
    }
    const parsedDays = Number.parseInt(expiresInDays, 10);
    const clampedDays = Number.isFinite(parsedDays)
      ? Math.min(PORTAL_LINK_MAX_EXPIRY_DAYS, Math.max(1, parsedDays))
      : PORTAL_LINK_DEFAULT_EXPIRY_DAYS;

    setCreating(true);
    setError(null);
    setGeneratedUrl(null);
    setCopied(false);

    try {
      const created = await createPortalLink({
        companyId,
        app: appApiName,
        model: modelApiName,
        recordId,
        body: {
          printTemplateName,
          lang,
          expiresInDays: clampedDays,
          allowAction,
          ...(allowAction && approveTransition.trim()
            ? { approveTransition: approveTransition.trim() }
            : {}),
          ...(allowAction && rejectTransition.trim()
            ? { rejectTransition: rejectTransition.trim() }
            : {}),
        },
      });
      const fullUrl =
        typeof window !== "undefined"
          ? `${window.location.origin}${created.portalPath}`
          : created.portalPath;
      setGeneratedUrl(fullUrl);
      setLinks((prev) => [created.link, ...prev]);
      toast.success(t("records.portal.createdToast"));
    } catch (err) {
      const message =
        err instanceof ApiError
          ? t(`errors.${err.code}`, { defaultValue: err.message })
          : t("records.portal.errors.createFailed");
      setError(message);
      toast.error(message);
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (linkId: string): Promise<void> => {
    setRevokingId(linkId);
    setError(null);
    try {
      const updated = await revokePortalLink({
        companyId,
        app: appApiName,
        model: modelApiName,
        recordId,
        linkId,
      });
      setLinks((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      toast.success(t("records.portal.revokedToast"));
    } catch (err) {
      const message =
        err instanceof ApiError
          ? t(`errors.${err.code}`, { defaultValue: err.message })
          : t("records.portal.errors.revokeFailed");
      setError(message);
      toast.error(message);
    } finally {
      setRevokingId(null);
    }
  };

  const handleCopy = async (): Promise<void> => {
    if (!generatedUrl) {
      return;
    }
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(generatedUrl);
      }
      setCopied(true);
      toast.success(t("records.portal.copiedToast"));
    } catch {
      toast.error(t("common.unexpectedError"));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[90vh] max-w-2xl overflow-y-auto"
        data-testid="share-portal-dialog"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Link2 className="h-5 w-5" aria-hidden="true" />
            <span>{t("records.portal.dialogTitle")}</span>
          </DialogTitle>
          <DialogDescription>{t("records.portal.dialogDescription")}</DialogDescription>
        </DialogHeader>

        {error && (
          <div
            role="alert"
            className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {error}
          </div>
        )}

        {generatedUrl && (
          <div className="space-y-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 p-3">
            <div className="text-sm font-medium text-foreground">
              {t("records.portal.generatedTitle")}
            </div>
            <p className="text-xs text-muted-foreground">{t("records.portal.generatedHint")}</p>
            <div className="flex items-center gap-2">
              <Input
                readOnly
                value={generatedUrl}
                data-testid="portal-generated-url"
                className="font-mono text-xs"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="portal-copy-url-btn"
                onClick={() => void handleCopy()}
              >
                {copied ? (
                  <Check className="me-1.5 h-4 w-4" aria-hidden="true" />
                ) : (
                  <Copy className="me-1.5 h-4 w-4" aria-hidden="true" />
                )}
                <span>{t("records.portal.copyButton")}</span>
              </Button>
            </div>
          </div>
        )}

        <form onSubmit={(e) => void handleCreate(e)} className="space-y-4 rounded-md border p-4">
          <div className="text-sm font-semibold">{t("records.portal.createSectionTitle")}</div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1.5 sm:col-span-1">
              <Label htmlFor="portal-template-select">{t("records.portal.templateLabel")}</Label>
              <select
                id="portal-template-select"
                value={printTemplateName}
                onChange={(e) => setPrintTemplateName(e.target.value)}
                data-testid="portal-template-select"
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                {templates.map((tpl) => (
                  <option key={tpl.name} value={tpl.name}>
                    {tpl.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="portal-lang-select">{t("records.portal.languageLabel")}</Label>
              <select
                id="portal-lang-select"
                value={lang}
                onChange={(e) => setLang(e.target.value === "ar" ? "ar" : "en")}
                data-testid="portal-lang-select"
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <option value="en">{t("records.portal.langEn")}</option>
                <option value="ar">{t("records.portal.langAr")}</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="portal-expiry-input">{t("records.portal.expiresInDaysLabel")}</Label>
              <Input
                id="portal-expiry-input"
                type="number"
                min={1}
                max={PORTAL_LINK_MAX_EXPIRY_DAYS}
                value={expiresInDays}
                onChange={(e) => setExpiresInDays(e.target.value)}
                data-testid="portal-expiry-input"
              />
            </div>
          </div>

          <div className="space-y-3">
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={allowAction}
                onChange={(e) => setAllowAction(e.target.checked)}
                data-testid="portal-allow-action-checkbox"
                className="h-4 w-4 rounded border-input accent-primary"
              />
              <span>{t("records.portal.allowActionLabel")}</span>
            </label>

            {allowAction && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="portal-approve-transition">
                    {t("records.portal.approveTransitionLabel")}
                  </Label>
                  <Input
                    id="portal-approve-transition"
                    value={approveTransition}
                    onChange={(e) => setApproveTransition(e.target.value)}
                    placeholder={t("records.portal.approveTransitionPlaceholder")}
                    data-testid="portal-approve-transition-input"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="portal-reject-transition">
                    {t("records.portal.rejectTransitionLabel")}
                  </Label>
                  <Input
                    id="portal-reject-transition"
                    value={rejectTransition}
                    onChange={(e) => setRejectTransition(e.target.value)}
                    placeholder={t("records.portal.rejectTransitionPlaceholder")}
                    data-testid="portal-reject-transition-input"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end">
            <Button
              type="submit"
              size="sm"
              disabled={creating || !printTemplateName}
              data-testid="portal-create-link-btn"
            >
              {creating ? t("records.portal.creating") : t("records.portal.createButton")}
            </Button>
          </div>
        </form>

        <div className="space-y-2">
          <div className="text-sm font-semibold">{t("records.portal.linksSectionTitle")}</div>
          {loadingLinks ? (
            <p className="py-4 text-center text-sm text-muted-foreground">
              {t("records.portal.loading")}
            </p>
          ) : links.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">
              {t("records.portal.empty")}
            </p>
          ) : (
            <div className="space-y-2" data-testid="portal-links-list">
              {links.map((link) => {
                const revoked = link.revokedAt !== null;
                const expired = !revoked && isExpired(link.expiresAt);
                return (
                  <div
                    key={link.id}
                    data-testid={`portal-link-row-${link.id}`}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3 text-sm"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-medium">
                          {t("records.portal.prefixLabel", { prefix: link.tokenPrefix })}
                        </span>
                        <Badge
                          variant={revoked ? "destructive" : expired ? "secondary" : "default"}
                        >
                          {revoked
                            ? t("records.portal.statusRevoked")
                            : expired
                              ? t("records.portal.statusExpired")
                              : t("records.portal.statusActive")}
                        </Badge>
                        {link.decision && (
                          <Badge
                            variant={link.decision === "approved" ? "default" : "destructive"}
                            data-testid={`portal-link-decision-${link.id}`}
                          >
                            {link.decision === "approved"
                              ? t("records.portal.decisionApproved")
                              : t("records.portal.decisionRejected")}
                            {link.signerName
                              ? ` · ${t("records.portal.decisionBy", { signer: link.signerName })}`
                              : ""}
                          </Badge>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                        <span>{link.printTemplateName}</span>
                        <span>
                          {t("records.portal.expiresLabel", {
                            date: formatDate(link.expiresAt, i18n.language),
                          })}
                        </span>
                        <span>{t("records.portal.viewsLabel", { count: link.viewCount })}</span>
                      </div>
                    </div>

                    {!revoked && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={revokingId === link.id}
                        data-testid={`portal-revoke-btn-${link.id}`}
                        onClick={() => void handleRevoke(link.id)}
                      >
                        <Trash2 className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {revokingId === link.id
                            ? t("records.portal.revoking")
                            : t("records.portal.revokeButton")}
                        </span>
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
