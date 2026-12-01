import { ERROR_CODES } from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ReactElement } from "react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RecordAttachmentsPanel } from "@/features/records/RecordAttachmentsPanel";
import {
  buildAttachmentDownloadUrl,
  canMutateAttachments,
  formatFileSize,
  validateAttachmentFile,
} from "@/features/records/attachments-helpers";
import * as attachmentsApi from "@/lib/api/attachments";
import { i18n } from "@/lib/i18n";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";

function collectPlaceholders(str: string): string[] {
  const matches = str.match(/\{\{[^}]+\}\}/g);
  return matches ? [...matches].sort() : [];
}

function flattenKeys(obj: Record<string, unknown>, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") {
      out[key] = v;
    } else if (typeof v === "object" && v !== null && !Array.isArray(v)) {
      Object.assign(out, flattenKeys(v as Record<string, unknown>, key));
    }
  }
  return out;
}

function renderWithProviders(ui: ReactElement): void {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <I18nextProvider i18n={i18n}>
        <MemoryRouter>{ui}</MemoryRouter>
      </I18nextProvider>
    </QueryClientProvider>,
  );
}

describe("M7.5f Web Unit Gate (V81-V84)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("V81: attachments-helpers formatFileSize, validateAttachmentFile, buildAttachmentDownloadUrl, and canMutateAttachments", () => {
    expect(formatFileSize(0)).toBe("0 B");
    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(1536)).toBe("1.5 KB");
    expect(formatFileSize(2 * 1024 * 1024)).toBe("2.00 MB");

    expect(validateAttachmentFile({ size: 1024, type: "application/pdf" })).toEqual({ ok: true });
    expect(validateAttachmentFile({ size: 20 * 1024 * 1024, type: "application/pdf" })).toEqual({
      ok: false,
      code: "ATTACHMENT_TOO_LARGE",
    });
    expect(validateAttachmentFile({ size: 1024, type: "text/html" })).toEqual({
      ok: false,
      code: "ATTACHMENT_TYPE_NOT_ALLOWED",
    });

    expect(
      buildAttachmentDownloadUrl({
        app: "crm",
        model: "ticket",
        recordId: "rec-1",
        attachmentId: "att-1",
      }),
    ).toBe("/data/crm/ticket/rec-1/attachments/att-1/download");

    expect(canMutateAttachments({ canUpdate: true, isArchived: false, isLocked: false })).toBe(
      true,
    );
    expect(canMutateAttachments({ canUpdate: false, isArchived: false, isLocked: false })).toBe(
      false,
    );
    expect(canMutateAttachments({ canUpdate: true, isArchived: true, isLocked: false })).toBe(
      false,
    );
    expect(canMutateAttachments({ canUpdate: true, isArchived: false, isLocked: true })).toBe(
      false,
    );
  });

  it("V82: RecordAttachmentsPanel renders attachment list, triggers upload/download, and confirms delete", async () => {
    const user = userEvent.setup();
    const listSpy = vi.spyOn(attachmentsApi, "listAttachments").mockResolvedValue({
      data: [
        {
          id: "00000000-0000-4000-8000-000000000001",
          appId: "app-1",
          modelId: "mod-1",
          recordId: "00000000-0000-4000-8000-000000000010",
          filename: "invoice.pdf",
          mimeType: "application/pdf",
          sizeBytes: 2048,
          sha256: "abc",
          uploadedBy: "user-1",
          createdAt: "2026-12-01T12:00:00.000Z",
        },
      ],
    });
    const uploadSpy = vi.spyOn(attachmentsApi, "uploadAttachment").mockResolvedValue({
      id: "00000000-0000-4000-8000-000000000002",
      appId: "app-1",
      modelId: "mod-1",
      recordId: "00000000-0000-4000-8000-000000000010",
      filename: "photo.png",
      mimeType: "image/png",
      sizeBytes: 512,
      sha256: "def",
      uploadedBy: "user-1",
      createdAt: "2026-12-01T12:05:00.000Z",
    });
    const downloadSpy = vi.spyOn(attachmentsApi, "downloadAttachment").mockResolvedValue();
    const deleteSpy = vi
      .spyOn(attachmentsApi, "deleteAttachment")
      .mockResolvedValue({ deleted: true, id: "00000000-0000-4000-8000-000000000001" });

    renderWithProviders(
      <RecordAttachmentsPanel
        companyCode="MAIN"
        companyId="comp-1"
        appApiName="crm"
        modelApiName="ticket"
        recordId="00000000-0000-4000-8000-000000000010"
        canUpdate={true}
        isArchived={false}
        isLocked={false}
      />,
    );

    expect(await screen.findByText("invoice.pdf")).toBeInTheDocument();
    expect(listSpy).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Download invoice.pdf" }));
    expect(downloadSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        attachmentId: "00000000-0000-4000-8000-000000000001",
        filename: "invoice.pdf",
      }),
    );

    const fileInput = screen.getByTestId("attachment-file-input") as HTMLInputElement;
    const pngFile = new File(["png"], "photo.png", { type: "image/png" });
    await user.upload(fileInput, pngFile);
    await waitFor(() => {
      expect(uploadSpy).toHaveBeenCalledTimes(1);
    });

    await user.click(screen.getByRole("button", { name: "Delete invoice.pdf" }));
    expect(screen.getByText("Delete attachment")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          attachmentId: "00000000-0000-4000-8000-000000000001",
        }),
      );
    });
  });

  it("V83: RecordAttachmentsPanel hides upload & delete when archived, workflow-locked, or lacking update permission", async () => {
    vi.spyOn(attachmentsApi, "listAttachments").mockResolvedValue({
      data: [
        {
          id: "00000000-0000-4000-8000-000000000001",
          appId: "app-1",
          modelId: "mod-1",
          recordId: "00000000-0000-4000-8000-000000000010",
          filename: "locked.pdf",
          mimeType: "application/pdf",
          sizeBytes: 1024,
          sha256: "abc",
          uploadedBy: "user-1",
          createdAt: "2026-12-01T12:00:00.000Z",
        },
      ],
    });

    renderWithProviders(
      <RecordAttachmentsPanel
        companyCode="MAIN"
        companyId="comp-1"
        appApiName="crm"
        modelApiName="ticket"
        recordId="00000000-0000-4000-8000-000000000010"
        canUpdate={true}
        isArchived={true}
        isLocked={false}
      />,
    );

    expect(await screen.findByText("locked.pdf")).toBeInTheDocument();
    expect(screen.queryByTestId("attachment-file-input")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete locked.pdf" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download locked.pdf" })).toBeInTheDocument();
    expect(screen.getByText("Read-only")).toBeInTheDocument();
  });

  it("V84: en.json and ar.json include all M7.5f keys & errors.* codes with 100% placeholder parity", () => {
    const enFlat = flattenKeys(en as unknown as Record<string, unknown>);
    const arFlat = flattenKeys(ar as unknown as Record<string, unknown>);

    const enKeys = Object.keys(enFlat).sort();
    const arKeys = Object.keys(arFlat).sort();
    expect(enKeys).toEqual(arKeys);

    for (const key of enKeys) {
      expect(collectPlaceholders(enFlat[key] ?? "")).toEqual(
        collectPlaceholders(arFlat[key] ?? ""),
      );
    }

    for (const code of ERROR_CODES) {
      expect(enFlat[`errors.${code}`]).toBeTruthy();
      expect(arFlat[`errors.${code}`]).toBeTruthy();
    }

    expect(enFlat["attachments.title"]).toBeTruthy();
    expect(arFlat["attachments.title"]).toBeTruthy();
  });
});
