import type { EmailTemplateDto } from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import i18n from "i18next";
import { initReactI18next, I18nextProvider } from "react-i18next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ModelEmailTemplatesCard } from "@/features/builder/email/ModelEmailTemplatesCard";
import { RecordChatterDrawer } from "@/features/records/RecordChatterDrawer";
import { SendByEmailDialog } from "@/features/records/SendByEmailDialog";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";

const listEmailTemplatesMock = vi.fn();
const createEmailTemplateMock = vi.fn();
const listRuntimeEmailTemplatesMock = vi.fn();
const previewRecordEmailMock = vi.fn();
const sendRecordEmailMock = vi.fn();

vi.mock("@/lib/api/email-templates", () => ({
  listEmailTemplates: (...args: unknown[]) => listEmailTemplatesMock(...args),
  createEmailTemplate: (...args: unknown[]) => createEmailTemplateMock(...args),
  updateEmailTemplate: vi.fn(),
  deleteEmailTemplate: vi.fn(),
  listRuntimeEmailTemplates: (...args: unknown[]) => listRuntimeEmailTemplatesMock(...args),
  previewRecordEmail: (...args: unknown[]) => previewRecordEmailMock(...args),
  sendRecordEmail: (...args: unknown[]) => sendRecordEmailMock(...args),
}));

vi.mock("@/lib/api/print-templates", () => ({
  listPrintTemplates: vi.fn().mockResolvedValue({
    data: [
      {
        id: "pt-1",
        appId: "app-1",
        modelId: "m-1",
        name: "invoice_pdf",
        label: "Invoice PDF",
        paperSize: "A4",
        orientation: "portrait",
        direction: "auto",
        htmlBody: "<h1>Invoice</h1>",
        css: "",
        headerHtml: "",
        footerHtml: "",
        showPageNumbers: false,
        enabled: true,
        revision: 1,
        createdBy: null,
        updatedBy: null,
        createdAt: "2026-12-25T00:00:00.000Z",
        updatedAt: "2026-12-25T00:00:00.000Z",
      },
    ],
  }),
}));

vi.mock("@/lib/api/attachments", () => ({
  listAttachments: vi.fn().mockResolvedValue({ data: [] }),
}));

vi.mock("@/lib/api/chatter", () => ({
  fetchChatterTimeline: vi.fn().mockResolvedValue({
    items: [
      {
        kind: "note",
        id: "em-1",
        createdAt: "2026-12-25T10:00:00.000Z",
        actorId: "u-1",
        actorName: "Ahmed",
        body: "Invoice INV-001",
        mentions: [],
        messageKind: "email",
        emailMeta: {
          to: "buyer@acme.test",
          subject: "Invoice INV-001",
          status: "sent",
          attachments: [
            {
              filename: "invoice_pdf.pdf",
              contentType: "application/pdf",
              source: "print_pdf",
            },
          ],
          jobId: "job-1",
          messageId: "<msg-1@test>",
        },
      },
    ],
    openActivityCount: 0,
  }),
  fetchRecordActivities: vi.fn().mockResolvedValue({ data: [] }),
  fetchMentionableUsers: vi.fn().mockResolvedValue({ data: [] }),
  createChatterNote: vi.fn(),
  createRecordActivity: vi.fn(),
  completeRecordActivity: vi.fn(),
  deleteRecordActivity: vi.fn(),
}));

const testI18n = i18n.createInstance();
void testI18n.use(initReactI18next).init({
  lng: "en",
  fallbackLng: "en",
  resources: { en: { translation: en }, ar: { translation: ar } },
  interpolation: { escapeValue: false },
});

function renderWithProviders(ui: React.ReactElement): ReturnType<typeof render> {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <I18nextProvider i18n={testI18n}>
      <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
    </I18nextProvider>,
  );
}

const SAMPLE_TPL: EmailTemplateDto = {
  id: "et-1",
  appId: "app-1",
  modelId: "m-1",
  name: "send_invoice",
  label: "Send Invoice",
  toExpr: "{{record.customer_email}}",
  ccExpr: "",
  replyToExpr: "",
  subjectTemplate: "Invoice {{record.number}}",
  bodyHtml: "<p>Hello</p>",
  printTemplateId: "pt-1",
  printTemplateName: "invoice_pdf",
  printTemplateLabel: "Invoice PDF",
  packageManaged: false,
  enabled: true,
  revision: 1,
  createdBy: null,
  updatedBy: null,
  createdAt: "2026-12-25T00:00:00.000Z",
  updatedAt: "2026-12-25T00:00:00.000Z",
};

describe("M58 Email Templates, PDF Attachments & Chatter Composer Web Gate (V283–V286)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.setItem("erp:chatter-open", "1");
    listEmailTemplatesMock.mockResolvedValue({ data: [SAMPLE_TPL] });
    createEmailTemplateMock.mockResolvedValue(SAMPLE_TPL);
    listRuntimeEmailTemplatesMock.mockResolvedValue({ data: [SAMPLE_TPL] });
    previewRecordEmailMock.mockResolvedValue({
      templateName: "send_invoice",
      label: "Send Invoice",
      to: "buyer@acme.test",
      cc: "",
      replyTo: "",
      subject: "Invoice INV-001",
      bodyHtml: "<p>Hello buyer</p>",
      printTemplate: { id: "pt-1", name: "invoice_pdf", label: "Invoice PDF" },
    });
    sendRecordEmailMock.mockResolvedValue({
      jobId: "job-1",
      chatterMessageId: "em-1",
      status: "queued",
    });
  });

  it("V283: ModelEmailTemplatesCard lists templates and creates a template linked to a Print Template", async () => {
    renderWithProviders(<ModelEmailTemplatesCard modelId="m-1" modelLabel="Invoice" fields={[]} />);
    await waitFor(() => expect(screen.getByText("Send Invoice")).toBeTruthy());

    fireEvent.click(screen.getByTestId("add-email-template-btn"));
    await waitFor(() => expect(screen.getByTestId("email-template-editor-dialog")).toBeTruthy());

    fireEvent.change(screen.getByTestId("email-template-label-input"), {
      target: { value: "Reminder Email" },
    });
    fireEvent.change(screen.getByTestId("email-template-name-input"), {
      target: { value: "reminder_email" },
    });
    fireEvent.click(screen.getByTestId("email-template-save-btn"));

    await waitFor(() => expect(createEmailTemplateMock).toHaveBeenCalledTimes(1));
  });

  it("V284: SendByEmailDialog previews resolved fields with PDF chip and submits email", async () => {
    const onSent = vi.fn();
    renderWithProviders(
      <SendByEmailDialog
        open={true}
        onOpenChange={vi.fn()}
        companyId="c-1"
        appApiName="sales"
        modelApiName="invoice"
        recordId="r-1"
        onSent={onSent}
      />,
    );

    await waitFor(() =>
      expect((screen.getByTestId("send-email-to-input") as HTMLInputElement).value).toBe(
        "buyer@acme.test",
      ),
    );
    expect(screen.getByTestId("email-pdf-attachment-chip")).toBeTruthy();

    fireEvent.click(screen.getByTestId("send-email-submit-btn"));
    await waitFor(() => expect(sendRecordEmailMock).toHaveBeenCalledTimes(1));
    expect(onSent).toHaveBeenCalledTimes(1);
  });

  it("V285: RecordChatterDrawer renders email entries with recipients, attachments, and Sent status badge", async () => {
    renderWithProviders(
      <RecordChatterDrawer
        companyCode="MAIN"
        companyId="c-1"
        appApiName="sales"
        modelApiName="invoice"
        recordId="r-1"
        recordUpdatedAt="2026-12-25T10:00:00.000Z"
        fields={[]}
        activityTypes={[]}
        canUpdate={true}
        isArchived={false}
        isLocked={false}
      />,
    );

    fireEvent.click(screen.getByTestId("chatter-drawer-toggle"));
    await waitFor(() => expect(screen.getByTestId("chatter-email-entry-em-1")).toBeTruthy());
    expect(screen.getByTestId("chatter-email-status-badge").textContent).toBe("Sent");
    expect(screen.getByText("invoice_pdf.pdf")).toBeTruthy();
  });

  it("V286: EN/AR i18n parity for all M58 builder.emailTemplates and records.email keys", () => {
    const enBuilderKeys = Object.keys(en.builder.emailTemplates).sort();
    const arBuilderKeys = Object.keys(ar.builder.emailTemplates).sort();
    expect(arBuilderKeys).toEqual(enBuilderKeys);

    const enRecordKeys = Object.keys(en.records.email).sort();
    const arRecordKeys = Object.keys(ar.records.email).sort();
    expect(arRecordKeys).toEqual(enRecordKeys);

    expect(Object.keys(ar.records.email.status).sort()).toEqual(
      Object.keys(en.records.email.status).sort(),
    );
  });
});
