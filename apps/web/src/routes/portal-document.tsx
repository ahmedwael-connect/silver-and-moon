import type { PortalDecision, PublicPortalDocumentResponse } from "@erp/shared";
import { AlertCircle, CheckCircle2, Clock, Download, FileX2, XCircle } from "lucide-react";
import { type ReactElement, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  downloadPublicPortalPdf,
  fetchPublicPortalDocument,
  submitPublicPortalDecision,
} from "@/lib/api/portal";
import { ApiError } from "@/lib/errors";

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

function formatDateTime(iso: string, locale: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function PortalDocumentPage(): ReactElement {
  const { token = "" } = useParams<{ token: string }>();
  const { t, i18n } = useTranslation();

  const [doc, setDoc] = useState<PublicPortalDocumentResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [downloading, setDownloading] = useState(false);

  const [signerName, setSignerName] = useState("");
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setErrorStatus(404);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setErrorStatus(null);

    void fetchPublicPortalDocument(token, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setDoc(data);
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) {
          return;
        }
        if (err instanceof ApiError) {
          setErrorStatus(err.status);
        } else {
          setErrorStatus(500);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [token]);

  const handleDownloadPdf = async (): Promise<void> => {
    if (!token) {
      return;
    }
    setDownloading(true);
    try {
      const { blob, filename } = await downloadPublicPortalPdf(token);
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = filename;
      anchor.style.display = "none";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch {
      toast.error(t("portal.errors.downloadFailed"));
    } finally {
      setDownloading(false);
    }
  };

  const handleDecision = async (decision: PortalDecision): Promise<void> => {
    const trimmedSigner = signerName.trim();
    if (!trimmedSigner) {
      setActionError(t("portal.errors.signerRequired"));
      return;
    }
    setActionError(null);
    setSubmitting(true);
    try {
      const trimmedComment = comment.trim();
      const result = await submitPublicPortalDecision(token, {
        decision,
        signerName: trimmedSigner,
        ...(trimmedComment ? { comment: trimmedComment } : {}),
      });
      setDoc((prev) =>
        prev
          ? {
              ...prev,
              decision: result.decision,
              signerName: result.signerName,
              decisionComment: trimmedComment || null,
              decidedAt: result.decidedAt,
            }
          : prev,
      );
      toast.success(t("portal.decisionSubmittedToast"));
    } catch (err) {
      const message = err instanceof ApiError ? err.message : t("portal.errors.submitFailed");
      setActionError(message);
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-muted/30 p-6">
        <p className="text-sm text-muted-foreground">{t("portal.loading")}</p>
      </div>
    );
  }

  if (errorStatus !== null || !doc) {
    const isNotFound = errorStatus === 404;
    const isGone = errorStatus === 410;
    const title = isNotFound
      ? t("portal.errors.notFoundTitle")
      : isGone
        ? t("portal.errors.expiredTitle")
        : t("portal.errors.genericTitle");
    const description = isNotFound
      ? t("portal.errors.notFoundDesc")
      : isGone
        ? t("portal.errors.expiredDesc")
        : t("portal.errors.genericDesc");

    return (
      <div className="flex min-h-screen items-center justify-center bg-muted/30 p-6">
        <div
          className="w-full max-w-md space-y-3 rounded-lg border bg-background p-6 text-center shadow-sm"
          data-testid="portal-error-state"
        >
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-muted">
            {isGone ? (
              <Clock className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
            ) : isNotFound ? (
              <FileX2 className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
            ) : (
              <AlertCircle className="h-6 w-6 text-destructive" aria-hidden="true" />
            )}
          </div>
          <h1 className="text-lg font-semibold">{title}</h1>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
      </div>
    );
  }

  const locale = doc.lang === "ar" ? "ar" : i18n.language;

  return (
    <div dir={doc.direction} className="min-h-screen bg-muted/30">
      <header className="border-b bg-background">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="min-w-0 space-y-1">
            <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {doc.companyName}
            </div>
            <h1 className="truncate text-xl font-semibold text-foreground">{doc.documentTitle}</h1>
            <Badge variant="secondary" className="text-xs">
              {t("portal.expiresBadge", { date: formatDate(doc.expiresAt, locale) })}
            </Badge>
          </div>

          <Button
            type="button"
            variant="outline"
            disabled={downloading}
            data-testid="portal-download-pdf-btn"
            onClick={() => void handleDownloadPdf()}
          >
            <Download className="me-2 h-4 w-4" aria-hidden="true" />
            <span>{downloading ? t("portal.downloadingPdf") : t("portal.downloadPdf")}</span>
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6">
        {doc.decision && (
          <div
            data-testid="portal-decision-badge"
            className="flex flex-wrap items-start gap-3 rounded-lg border bg-background p-4 shadow-sm"
          >
            {doc.decision === "approved" ? (
              <CheckCircle2 className="mt-0.5 h-5 w-5 text-emerald-600" aria-hidden="true" />
            ) : (
              <XCircle className="mt-0.5 h-5 w-5 text-destructive" aria-hidden="true" />
            )}
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={doc.decision === "approved" ? "default" : "destructive"}>
                  {doc.decision === "approved"
                    ? t("portal.decisionApprovedBadge")
                    : t("portal.decisionRejectedBadge")}
                </Badge>
                {doc.signerName && doc.decidedAt && (
                  <span className="text-sm text-muted-foreground">
                    {t("portal.decisionRecordedBy", {
                      signer: doc.signerName,
                      date: formatDateTime(doc.decidedAt, locale),
                    })}
                  </span>
                )}
              </div>
              {doc.decisionComment && (
                <p className="text-sm text-foreground">
                  <span className="font-medium">{t("portal.decisionCommentLabel")} </span>
                  <span>{doc.decisionComment}</span>
                </p>
              )}
            </div>
          </div>
        )}

        <div className="overflow-hidden rounded-lg border bg-white shadow-sm">
          <iframe
            sandbox=""
            srcDoc={doc.html}
            title={doc.documentTitle || t("portal.iframeTitle")}
            data-testid="portal-document-iframe"
            className="h-[70vh] w-full border-0 bg-white"
          />
        </div>

        {doc.allowAction && !doc.decision && (
          <section className="space-y-4 rounded-lg border bg-background p-5 shadow-sm">
            <div className="space-y-1">
              <h2 className="text-base font-semibold">{t("portal.actionSectionTitle")}</h2>
              <p className="text-sm text-muted-foreground">{t("portal.actionSectionDesc")}</p>
            </div>

            {actionError && (
              <div
                role="alert"
                className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {actionError}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="portal-signer-input">{t("portal.signerNameLabel")}</Label>
                <Input
                  id="portal-signer-input"
                  value={signerName}
                  onChange={(e) => setSignerName(e.target.value)}
                  placeholder={t("portal.signerNamePlaceholder")}
                  data-testid="portal-signer-input"
                  disabled={submitting}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="portal-comment-input">{t("portal.commentLabel")}</Label>
                <textarea
                  id="portal-comment-input"
                  rows={3}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder={t("portal.commentPlaceholder")}
                  data-testid="portal-comment-input"
                  disabled={submitting}
                  className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3">
              <Button
                type="button"
                variant="outline"
                disabled={submitting}
                data-testid="portal-reject-btn"
                onClick={() => void handleDecision("rejected")}
              >
                <XCircle className="me-1.5 h-4 w-4" aria-hidden="true" />
                <span>{submitting ? t("portal.submitting") : t("portal.rejectButton")}</span>
              </Button>
              <Button
                type="button"
                disabled={submitting}
                data-testid="portal-approve-btn"
                onClick={() => void handleDecision("approved")}
              >
                <CheckCircle2 className="me-1.5 h-4 w-4" aria-hidden="true" />
                <span>{submitting ? t("portal.submitting") : t("portal.approveButton")}</span>
              </Button>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
