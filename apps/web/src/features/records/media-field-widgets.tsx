import { FileText, Image as ImageIcon, Loader2, Paperclip, Trash2, Upload } from "lucide-react";
import { type ReactElement, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { getFieldFileUrl, uploadFieldFile } from "@/lib/api/attachments";
import { ApiError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import type { FieldWidgetProps } from "./field-widgets";

export function ImageFieldWidget({
  id,
  field,
  value,
  onChange,
  onBlur,
  disabled,
  hasError,
  companyId,
  parentApp,
  parentModel,
  t,
}: FieldWidgetProps): ReactElement {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [filename, setFilename] = useState<string | null>(null);
  const isCircle = field.config.shape === "circle";

  useEffect(() => {
    setFilename(null);
  }, [value]);

  const previewUrl =
    value && parentApp && parentModel
      ? getFieldFileUrl({
          companyId,
          app: parentApp,
          model: parentModel,
          attachmentId: value,
          inline: true,
        })
      : null;

  const handleFileChange = async (file: File | undefined): Promise<void> => {
    if (!file || !parentApp || !parentModel) return;
    setErrorText(null);
    setUploading(true);
    try {
      const uploaded = await uploadFieldFile({
        companyId,
        app: parentApp,
        model: parentModel,
        fieldApiName: field.apiName,
        file,
      });
      setFilename(uploaded.filename);
      onChange(uploaded.id);
      onBlur();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorText(err.message);
      } else {
        setErrorText(t("widgets.media.uploadFailed"));
      }
    } finally {
      setUploading(false);
      if (inputRef.current) {
        inputRef.current.value = "";
      }
    }
  };

  return (
    <div
      data-testid={`widget-${field.apiName}`}
      className={cn(
        "flex items-center gap-3 rounded-lg border border-dashed border-input bg-muted/20 p-3",
        hasError && "border-destructive",
      )}
    >
      <div
        className={cn(
          "flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden border border-border bg-muted",
          isCircle ? "rounded-full" : "rounded-md",
        )}
      >
        {previewUrl ? (
          <img
            src={previewUrl}
            alt={filename ?? field.label}
            className="h-full w-full object-cover"
          />
        ) : (
          <ImageIcon className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={inputRef}
            id={id}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            disabled={disabled || uploading}
            data-testid={`file-input-${field.apiName}`}
            onChange={(e) => void handleFileChange(e.target.files?.[0])}
            className="sr-only"
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled || uploading}
            onClick={() => inputRef.current?.click()}
            className="h-8 gap-1.5 text-xs"
          >
            {uploading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {value ? t("widgets.media.replaceImage") : t("widgets.media.uploadImage")}
          </Button>
          {value && !disabled && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid={`clear-media-${field.apiName}`}
              onClick={() => {
                setFilename(null);
                setErrorText(null);
                onChange("");
                onBlur();
              }}
              className="h-8 gap-1 text-xs text-muted-foreground hover:text-destructive"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              {t("widgets.media.remove")}
            </Button>
          )}
        </div>
        {filename && <span className="truncate text-xs text-muted-foreground">{filename}</span>}
        {errorText && (
          <span role="alert" className="text-xs text-destructive">
            {errorText}
          </span>
        )}
      </div>
    </div>
  );
}

export function FileFieldWidget({
  id,
  field,
  value,
  onChange,
  onBlur,
  disabled,
  hasError,
  companyId,
  parentApp,
  parentModel,
  t,
}: FieldWidgetProps): ReactElement {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [filename, setFilename] = useState<string | null>(null);

  useEffect(() => {
    setFilename(null);
  }, [value]);

  const downloadUrl =
    value && parentApp && parentModel
      ? getFieldFileUrl({
          companyId,
          app: parentApp,
          model: parentModel,
          attachmentId: value,
        })
      : null;

  const handleFileChange = async (file: File | undefined): Promise<void> => {
    if (!file || !parentApp || !parentModel) return;
    setErrorText(null);
    setUploading(true);
    try {
      const uploaded = await uploadFieldFile({
        companyId,
        app: parentApp,
        model: parentModel,
        fieldApiName: field.apiName,
        file,
      });
      setFilename(uploaded.filename);
      onChange(uploaded.id);
      onBlur();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorText(err.message);
      } else {
        setErrorText(t("widgets.media.uploadFailed"));
      }
    } finally {
      setUploading(false);
      if (inputRef.current) {
        inputRef.current.value = "";
      }
    }
  };

  return (
    <div
      data-testid={`widget-${field.apiName}`}
      className={cn(
        "flex flex-col gap-2 rounded-lg border border-input bg-background p-2.5",
        hasError && "border-destructive",
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          id={id}
          type="file"
          disabled={disabled || uploading}
          data-testid={`file-input-${field.apiName}`}
          onChange={(e) => void handleFileChange(e.target.files?.[0])}
          className="sr-only"
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || uploading}
          onClick={() => inputRef.current?.click()}
          className="h-8 gap-1.5 text-xs"
        >
          {uploading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {value ? t("widgets.media.replaceFile") : t("widgets.media.uploadFile")}
        </Button>

        {downloadUrl && (
          <a
            href={downloadUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid={`download-media-${field.apiName}`}
            className="inline-flex max-w-[240px] items-center gap-1.5 truncate rounded-md border border-border bg-muted/50 px-2.5 py-1 text-xs font-medium text-foreground hover:bg-accent"
          >
            <FileText className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
            <span className="truncate">{filename ?? t("widgets.media.downloadFile")}</span>
          </a>
        )}

        {value && !disabled && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid={`clear-media-${field.apiName}`}
            onClick={() => {
              setFilename(null);
              setErrorText(null);
              onChange("");
              onBlur();
            }}
            className="h-8 gap-1 text-xs text-muted-foreground hover:text-destructive"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            {t("widgets.media.remove")}
          </Button>
        )}
      </div>

      {errorText && (
        <span role="alert" className="text-xs text-destructive">
          {errorText}
        </span>
      )}
    </div>
  );
}
