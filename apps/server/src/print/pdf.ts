import type { PrintOrientation, PrintPaperSize } from "@erp/shared";
import { chromium, type Browser } from "playwright-core";
import { PrintTemplateError } from "./errors.js";

export interface PdfRenderOptions {
  html: string;
  paperSize: PrintPaperSize;
  orientation: PrintOrientation;
  displayHeaderFooter?: boolean;
  headerTemplate?: string;
  footerTemplate?: string;
  margin?: { top?: string; bottom?: string; left?: string; right?: string };
  timeoutMs?: number;
}

export interface PdfRenderer {
  renderPdf(options: PdfRenderOptions): Promise<Buffer>;
  close(): Promise<void>;
}

const PDF_RENDER_TIMEOUT_MS = 15_000;

export class ChromiumPdfRenderer implements PdfRenderer {
  private browserPromise: Promise<Browser> | null = null;

  private async getBrowser(): Promise<Browser> {
    if (!this.browserPromise) {
      this.browserPromise = chromium
        .launch({
          headless: true,
          args: ["--no-sandbox", "--disable-setuid-sandbox"],
        })
        .catch((err: unknown) => {
          this.browserPromise = null;
          throw err;
        });
    }
    return this.browserPromise;
  }

  async renderPdf(options: PdfRenderOptions): Promise<Buffer> {
    let browser: Browser;
    try {
      browser = await this.getBrowser();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to launch Chromium";
      throw new PrintTemplateError("PDF_RENDER_FAILED", `PDF renderer unavailable: ${msg}`, 500);
    }

    const context = await browser.newContext({
      javaScriptEnabled: false,
    });

    const timeoutMs = options.timeoutMs ?? PDF_RENDER_TIMEOUT_MS;
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(timeoutMs);

      await page.route("**/*", async (route) => {
        const url = route.request().url();
        if (url.startsWith("data:") || url === "about:blank") {
          await route.continue();
          return;
        }
        await route.abort();
      });

      await page.setContent(options.html, {
        waitUntil: "load",
        timeout: timeoutMs,
      });

      const pdfBytes = await page.pdf({
        format: options.paperSize,
        landscape: options.orientation === "landscape",
        printBackground: true,
        ...(options.displayHeaderFooter
          ? {
              displayHeaderFooter: true,
              headerTemplate: options.headerTemplate ?? "<div></div>",
              footerTemplate: options.footerTemplate ?? "<div></div>",
            }
          : {}),
        ...(options.margin ? { margin: options.margin } : {}),
      });

      return Buffer.from(pdfBytes);
    } catch (err) {
      if (err instanceof PrintTemplateError) throw err;
      const msg = err instanceof Error ? err.message : "Unknown PDF render failure";
      throw new PrintTemplateError("PDF_RENDER_FAILED", `PDF generation failed: ${msg}`, 500);
    } finally {
      await context.close().catch(() => undefined);
    }
  }

  async close(): Promise<void> {
    const promise = this.browserPromise;
    this.browserPromise = null;
    if (!promise) return;
    try {
      const browser = await promise;
      await browser.close();
    } catch {
      // Ignore close errors during shutdown
    }
  }
}
