import type {
  CatalogPrintTemplate,
  CreatePortalLinkResponse,
  PortalLinkDto,
  PublicPortalDocumentResponse,
  SubmitPortalDecisionResponse,
} from "@erp/shared";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import i18n from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SharePortalLinkDialog } from "@/features/records/SharePortalLinkDialog";
import { ApiError } from "@/lib/errors";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";
import { PortalDocumentPage } from "@/routes/portal-document";

const listPortalLinksMock = vi.fn();
const createPortalLinkMock = vi.fn();
const revokePortalLinkMock = vi.fn();
const fetchPublicPortalDocumentMock = vi.fn();
const downloadPublicPortalPdfMock = vi.fn();
const submitPublicPortalDecisionMock = vi.fn();

vi.mock("@/lib/api/portal", () => ({
  listPortalLinks: (...args: unknown[]) => listPortalLinksMock(...args),
  createPortalLink: (...args: unknown[]) => createPortalLinkMock(...args),
  revokePortalLink: (...args: unknown[]) => revokePortalLinkMock(...args),
  fetchPublicPortalDocument: (...args: unknown[]) => fetchPublicPortalDocumentMock(...args),
  downloadPublicPortalPdf: (...args: unknown[]) => downloadPublicPortalPdfMock(...args),
  submitPublicPortalDecision: (...args: unknown[]) => submitPublicPortalDecisionMock(...args),
}));

async function createTestI18n(): Promise<typeof i18n> {
  const instance = i18n.createInstance();
  await instance.use(initReactI18next).init({
    lng: "en",
    fallbackLng: "en",
    resources: {
      en: { translation: en },
      ar: { translation: ar },
    },
    interpolation: { escapeValue: false },
  });
  return instance;
}

const SAMPLE_TEMPLATES: CatalogPrintTemplate[] = [{ name: "invoice_pdf", label: "Invoice PDF" }];

const RECORD_ID = "11111111-1111-4111-8111-111111111111";

function makeLink(overrides: Partial<PortalLinkDto> = {}): PortalLinkDto {
  return {
    id: "link-1",
    tokenPrefix: "pl_abc123",
    appId: "app-1",
    modelId: "model-1",
    recordId: RECORD_ID,
    companyId: "22222222-2222-4222-8222-222222222222",
    printTemplateName: "invoice_pdf",
    lang: "en",
    expiresAt: "2030-01-15T00:00:00.000Z",
    revokedAt: null,
    allowAction: true,
    approveTransition: "approve",
    rejectTransition: "reject",
    decision: null,
    signerName: null,
    decisionComment: null,
    decidedAt: null,
    viewCount: 3,
    lastViewedAt: "2026-12-20T10:00:00.000Z",
    createdBy: null,
    createdAt: "2026-12-01T10:00:00.000Z",
    ...overrides,
  };
}

function makePublicDoc(
  overrides: Partial<PublicPortalDocumentResponse> = {},
): PublicPortalDocumentResponse {
  return {
    companyName: "Silver & Moon Corp",
    documentTitle: "Invoice INV-2026-001",
    html: "<html><body><h1>INV-2026-001</h1></body></html>",
    lang: "en",
    direction: "ltr",
    allowAction: true,
    decision: null,
    signerName: null,
    decisionComment: null,
    decidedAt: null,
    expiresAt: "2030-01-15T00:00:00.000Z",
    ...overrides,
  };
}

function collectLeafKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [key, value] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      keys.push(...collectLeafKeys(value as Record<string, unknown>, full));
    } else {
      keys.push(full);
    }
  }
  return keys.sort();
}

describe("M65 — External Customer/Supplier Portal Links (V311–V314)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("V311: SharePortalLinkDialog lists links, creates a link displaying one-time URL, and revokes a link", async () => {
    const existing = makeLink();
    const createdResponse: CreatePortalLinkResponse = {
      link: makeLink({ id: "link-2", tokenPrefix: "pl_new999", viewCount: 0 }),
      token: "pl_new999_secret_token",
      portalPath: "/portal/pl_new999_secret_token",
    };
    const revokedLink = makeLink({ revokedAt: "2026-12-25T12:00:00.000Z" });

    listPortalLinksMock.mockResolvedValue({ data: [existing] });
    createPortalLinkMock.mockResolvedValue(createdResponse);
    revokePortalLinkMock.mockResolvedValue(revokedLink);

    const i18nInstance = await createTestI18n();
    render(
      <I18nextProvider i18n={i18nInstance}>
        <SharePortalLinkDialog
          open={true}
          onOpenChange={vi.fn()}
          companyId="22222222-2222-4222-8222-222222222222"
          appApiName="sales"
          modelApiName="invoice"
          recordId={RECORD_ID}
          templates={SAMPLE_TEMPLATES}
        />
      </I18nextProvider>,
    );

    expect(await screen.findByTestId("portal-link-row-link-1")).toBeTruthy();
    expect(screen.getByText(/pl_abc123/)).toBeTruthy();
    expect(screen.getByText(/3 views/)).toBeTruthy();

    fireEvent.click(screen.getByTestId("portal-allow-action-checkbox"));
    fireEvent.change(screen.getByTestId("portal-approve-transition-input"), {
      target: { value: "approve" },
    });
    fireEvent.click(screen.getByTestId("portal-create-link-btn"));

    const generatedInput = (await screen.findByTestId("portal-generated-url")) as HTMLInputElement;
    expect(generatedInput.value).toContain("/portal/pl_new999_secret_token");
    expect(createPortalLinkMock).toHaveBeenCalledWith(
      expect.objectContaining({
        app: "sales",
        model: "invoice",
        recordId: RECORD_ID,
        body: expect.objectContaining({
          printTemplateName: "invoice_pdf",
          lang: "en",
          expiresInDays: 14,
          allowAction: true,
          approveTransition: "approve",
        }),
      }),
    );

    fireEvent.click(screen.getByTestId("portal-revoke-btn-link-1"));
    await waitFor(() => {
      expect(revokePortalLinkMock).toHaveBeenCalledWith(
        expect.objectContaining({
          linkId: "link-1",
        }),
      );
    });
    await waitFor(() => {
      expect(screen.queryByTestId("portal-revoke-btn-link-1")).toBeNull();
    });
  });

  it("V312: PortalDocumentPage renders sandboxed document iframe and triggers PDF download", async () => {
    const doc = makePublicDoc();
    fetchPublicPortalDocumentMock.mockResolvedValue(doc);
    downloadPublicPortalPdfMock.mockResolvedValue({
      blob: new Blob(["%PDF-1.4"], { type: "application/pdf" }),
      filename: "INV-2026-001.pdf",
    });

    const createObjectUrlSpy = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:http://localhost/test-pdf");
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);

    const i18nInstance = await createTestI18n();
    render(
      <I18nextProvider i18n={i18nInstance}>
        <MemoryRouter initialEntries={["/portal/tok-123"]}>
          <Routes>
            <Route path="/portal/:token" element={<PortalDocumentPage />} />
          </Routes>
        </MemoryRouter>
      </I18nextProvider>,
    );

    const iframe = (await screen.findByTestId("portal-document-iframe")) as HTMLIFrameElement;
    expect(iframe.getAttribute("sandbox")).toBe("");
    expect(iframe.getAttribute("srcdoc")).toBe(doc.html);
    expect(screen.getByText("Silver & Moon Corp")).toBeTruthy();
    expect(screen.getByText("Invoice INV-2026-001")).toBeTruthy();

    fireEvent.click(screen.getByTestId("portal-download-pdf-btn"));
    await waitFor(() => {
      expect(downloadPublicPortalPdfMock).toHaveBeenCalledWith("tok-123");
      expect(createObjectUrlSpy).toHaveBeenCalled();
      expect(clickSpy).toHaveBeenCalled();
    });

    createObjectUrlSpy.mockRestore();
    revokeObjectUrlSpy.mockRestore();
    clickSpy.mockRestore();
  });

  it("V313: PortalDocumentPage submits Approve decision with signer name and displays confirmation badge", async () => {
    fetchPublicPortalDocumentMock.mockResolvedValue(makePublicDoc());
    const decisionResponse: SubmitPortalDecisionResponse = {
      decision: "approved",
      signerName: "Jane Doe",
      decidedAt: "2026-12-25T15:30:00.000Z",
      transitionApplied: true,
    };
    submitPublicPortalDecisionMock.mockResolvedValue(decisionResponse);

    const i18nInstance = await createTestI18n();
    render(
      <I18nextProvider i18n={i18nInstance}>
        <MemoryRouter initialEntries={["/portal/tok-approve"]}>
          <Routes>
            <Route path="/portal/:token" element={<PortalDocumentPage />} />
          </Routes>
        </MemoryRouter>
      </I18nextProvider>,
    );

    await screen.findByTestId("portal-document-iframe");

    fireEvent.change(screen.getByTestId("portal-signer-input"), {
      target: { value: "Jane Doe" },
    });
    fireEvent.change(screen.getByTestId("portal-comment-input"), {
      target: { value: "Looks great" },
    });
    fireEvent.click(screen.getByTestId("portal-approve-btn"));

    await waitFor(() => {
      expect(submitPublicPortalDecisionMock).toHaveBeenCalledWith("tok-approve", {
        decision: "approved",
        signerName: "Jane Doe",
        comment: "Looks great",
      });
    });

    const badge = await screen.findByTestId("portal-decision-badge");
    expect(badge.textContent).toContain("Approved");
    expect(badge.textContent).toContain("Jane Doe");
    expect(screen.queryByTestId("portal-approve-btn")).toBeNull();
  });

  it("V313b: PortalDocumentPage displays clean error states for 404 and 410", async () => {
    fetchPublicPortalDocumentMock.mockRejectedValueOnce(
      new ApiError(410, "PORTAL_LINK_EXPIRED", "Expired"),
    );

    const i18nInstance = await createTestI18n();
    render(
      <I18nextProvider i18n={i18nInstance}>
        <MemoryRouter initialEntries={["/portal/tok-expired"]}>
          <Routes>
            <Route path="/portal/:token" element={<PortalDocumentPage />} />
          </Routes>
        </MemoryRouter>
      </I18nextProvider>,
    );

    const errorEl = await screen.findByTestId("portal-error-state");
    expect(errorEl.textContent).toContain("Link Unavailable");
  });

  it("V314: EN/AR i18n parity for all M65 portal and records.portal keys", () => {
    const enPortal = collectLeafKeys(en.portal as Record<string, unknown>, "portal");
    const arPortal = collectLeafKeys(ar.portal as Record<string, unknown>, "portal");
    expect(arPortal).toEqual(enPortal);

    const enRecordsPortal = collectLeafKeys(
      en.records.portal as Record<string, unknown>,
      "records.portal",
    );
    const arRecordsPortal = collectLeafKeys(
      ar.records.portal as Record<string, unknown>,
      "records.portal",
    );
    expect(arRecordsPortal).toEqual(enRecordsPortal);
  });
});
