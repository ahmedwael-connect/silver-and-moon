import { type AttachmentDto, DEFAULT_ALLOWED_ATTACHMENT_MIMES } from "@erp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Paperclip, Trash2, Upload } from "lucide-react";
import { type ChangeEvent, type ReactElement, useRef, useState } from "react";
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
import {
  deleteAttachment,
  downloadAttachment,
  listAttachments,
  uploadAttachment,
} from "@/lib/api/attachments";
import { getErrorMessage } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";
import {
  canMutateAttachments,
  formatFileSize,
  validateAttachmentFile,
} from "./attachments-helpers";
import { formatDateTime } from "./format";

export interface RecordAttachmentsPanelProps {
  companyCode: string;
  companyId: string | null;
  appApiName: string;
  modelApiName: string;
  recordId: string;
  canUpdate: boolean;
  isArchived: boolean;
  isLocked: boolean;
  maxBytes?: number;
}

export function RecordAttachmentsPanel({
  companyCode,
  companyId,
  appApiName,
  modelApiName,
  recordId,
  canUpdate,
  isArchived,
  isLocked,
  maxBytes,
}: RecordAttachmentsPanelProps): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<AttachmentDto | null>(null);

  const mutable = canMutateAttachments({ canUpdate, isArchived, isLocked });
  const queryKey = queryKeys.data.attachments(companyCode, appApiName, modelApiName, recordId);

  const attachmentsQuery = useQuery({
    queryKey,
    queryFn: ({ signal }) =>
      listAttachments(
        {
          companyId,
          app: appApiName,
          model: modelApiName,
          recordId,
        },
        signal,
      ),
  });

  const uploadMutation = useMutation({
    mutationFn: (file: File) =>
      uploadAttachment({
        companyId,
        app: appApiName,
        model: modelApiName,
        recordId,
        file,
      }),
    onSuccess: async () => {
      setInlineError(null);
      await queryClient.invalidateQueries({ queryKey });
      toast.success(t("attachments.uploaded"));
    },
    onError: (err) => {
      const msg = getErrorMessage(t, err);
      setInlineError(msg);
      toast.error(msg);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (attachmentId: string) =>
      deleteAttachment({
        companyId,
        app: appApiName,
        model: modelApiName,
        recordId,
        attachmentId,
      }),
    onSuccess: async () => {
      setConfirmDeleteTarget(null);
      await queryClient.invalidateQueries({ queryKey });
      toast.success(t("attachments.deleted"));
    },
    onError: (err) => {
      toast.error(getErrorMessage(t, err));
    },
  });

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !mutable) {
      return;
    }

    const validation = validateAttachmentFile(
      file,
      maxBytes !== undefined ? { maxBytes } : undefined,
    );
    if (!validation.ok) {
      const message = t(`errors.${validation.code}`);
      setInlineError(message);
      return;
    }

    setInlineError(null);
    uploadMutation.mutate(file);
  };

  const handleDownload = async (attachment: AttachmentDto): Promise<void> => {
    try {
      await downloadAttachment({
        companyId,
        app: appApiName,
        model: modelApiName,
        recordId,
        attachmentId: attachment.id,
        filename: attachment.filename,
      });
    } catch (err) {
      toast.error(getErrorMessage(t, err));
    }
  };

  const items = attachmentsQuery.data?.data ?? [];

  return (
    <section
      aria-labelledby="record-attachments-heading"
      className="rounded-lg border border-border bg-card p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Paperclip className="size-4 text-muted-foreground" aria-hidden="true" />
          <h2 id="record-attachments-heading" className="text-sm font-semibold">
            {t("attachments.title")}
          </h2>
          <Badge variant="secondary">{items.length}</Badge>
        </div>

        {mutable ? (
          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept={DEFAULT_ALLOWED_ATTACHMENT_MIMES.join(",")}
              aria-label={t("attachments.upload")}
              data-testid="attachment-file-input"
              className="sr-only"
              onChange={handleFileChange}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={uploadMutation.isPending}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="me-1.5 size-4" aria-hidden="true" />
              {uploadMutation.isPending ? t("attachments.uploading") : t("attachments.upload")}
            </Button>
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">{t("attachments.readOnlyHint")}</span>
        )}
      </div>

      {inlineError && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {inlineError}
        </p>
      )}

      {attachmentsQuery.isPending && (
        <p className="mt-3 text-sm text-muted-foreground">{t("common.loading")}</p>
      )}

      {attachmentsQuery.isError && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {getErrorMessage(t, attachmentsQuery.error)}
        </p>
      )}

      {!attachmentsQuery.isPending && !attachmentsQuery.isError && items.length === 0 && (
        <p className="mt-3 text-sm text-muted-foreground">{t("attachments.empty")}</p>
      )}

      {items.length > 0 && (
        <ul className="mt-3 divide-y divide-border rounded-md border border-border">
          {items.map((item) => {
            const formattedDate = formatDateTime(item.createdAt);
            return (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{item.filename}</p>
                  <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                    <span>{formatFileSize(item.sizeBytes)}</span>
                    <span dir="ltr">{item.mimeType}</span>
                    <span title={formattedDate.utcTooltip}>{formattedDate.localText}</span>
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={t("attachments.downloadAria", { filename: item.filename })}
                    onClick={() => void handleDownload(item)}
                  >
                    <Download className="me-1 size-4" aria-hidden="true" />
                    {t("attachments.download")}
                  </Button>
                  {mutable && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:text-destructive"
                      aria-label={t("attachments.deleteAria", { filename: item.filename })}
                      onClick={() => setConfirmDeleteTarget(item)}
                    >
                      <Trash2 className="me-1 size-4" aria-hidden="true" />
                      {t("attachments.delete")}
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog
        open={confirmDeleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deleteMutation.isPending) {
            setConfirmDeleteTarget(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("attachments.deleteConfirmTitle")}</DialogTitle>
            <DialogDescription>
              {t("attachments.deleteConfirmDescription", {
                filename: confirmDeleteTarget?.filename ?? "",
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={deleteMutation.isPending}
              onClick={() => setConfirmDeleteTarget(null)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (confirmDeleteTarget) {
                  deleteMutation.mutate(confirmDeleteTarget.id);
                }
              }}
            >
              {deleteMutation.isPending
                ? t("common.deleting")
                : t("attachments.deleteConfirmAction")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
