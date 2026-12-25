import nodemailer, { type Transporter } from "nodemailer";

export interface EmailAttachment {
  filename: string;
  content: Buffer;
  contentType?: string;
}

export interface EmailMessage {
  to: string;
  cc?: string;
  replyTo?: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: EmailAttachment[];
}

export interface EmailSendResult {
  messageId: string;
  mode: "smtp" | "capture";
}

export interface CapturedEmail extends EmailMessage {
  from: string;
  messageId: string;
  capturedAt: string;
}

export interface SmtpConfig {
  host?: string;
  port: number;
  secure: boolean;
  user?: string;
  pass?: string;
  from: string;
}

export interface Mailer {
  readonly mode: "smtp" | "capture";
  send(message: EmailMessage): Promise<EmailSendResult>;
}

export class SmtpMailer implements Mailer {
  public readonly mode = "smtp" as const;
  private readonly transporter: Transporter;
  private readonly from: string;

  constructor(config: SmtpConfig & { host: string }) {
    this.from = config.from;
    this.transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      ...(config.user !== undefined && config.pass !== undefined
        ? { auth: { user: config.user, pass: config.pass } }
        : {}),
    });
  }

  async send(message: EmailMessage): Promise<EmailSendResult> {
    const info = await this.transporter.sendMail({
      from: this.from,
      to: message.to,
      ...(message.cc ? { cc: message.cc } : {}),
      ...(message.replyTo ? { replyTo: message.replyTo } : {}),
      subject: message.subject,
      text: message.text,
      ...(message.html !== undefined ? { html: message.html } : {}),
      ...(message.attachments && message.attachments.length > 0
        ? {
            attachments: message.attachments.map((att) => ({
              filename: att.filename,
              content: att.content,
              ...(att.contentType ? { contentType: att.contentType } : {}),
            })),
          }
        : {}),
    });
    const messageId =
      typeof info.messageId === "string" && info.messageId.length > 0
        ? info.messageId
        : `smtp-${Date.now()}`;
    return { messageId, mode: "smtp" };
  }
}

export class CaptureMailer implements Mailer {
  public readonly mode = "capture" as const;
  private readonly from: string;
  private readonly messages: CapturedEmail[] = [];
  private seq = 0;

  constructor(from = "Silver & Moon <noreply@localhost>") {
    this.from = from;
  }

  async send(message: EmailMessage): Promise<EmailSendResult> {
    this.seq += 1;
    const messageId = `<capture-${this.seq}-${Date.now()}@localhost>`;
    this.messages.push({
      ...message,
      from: this.from,
      messageId,
      capturedAt: new Date().toISOString(),
    });
    return { messageId, mode: "capture" };
  }

  getCaptured(): readonly CapturedEmail[] {
    return this.messages;
  }

  clear(): void {
    this.messages.length = 0;
  }
}

export function createMailer(config: SmtpConfig): Mailer {
  if (config.host !== undefined && config.host.trim().length > 0) {
    return new SmtpMailer({ ...config, host: config.host.trim() });
  }
  return new CaptureMailer(config.from);
}
