import nodemailer from 'nodemailer';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** Porta de envio de e-mail. Adaptadores: SMTP (dev com Mailpit, produção com SES/Resend SMTP) e memória (testes). */
export interface EmailTransport {
  send(message: EmailMessage & { from: string }): Promise<void>;
}

export const EMAIL_TRANSPORT = Symbol('EMAIL_TRANSPORT');

export class SmtpEmailTransport implements EmailTransport {
  private readonly transporter;
  constructor(smtpUrl: string) {
    this.transporter = nodemailer.createTransport(smtpUrl);
  }
  async send(message: EmailMessage & { from: string }): Promise<void> {
    await this.transporter.sendMail(message);
  }
}

/** Somente para testes automatizados — bloqueado em produção pela validação de ambiente. */
export class MemoryEmailTransport implements EmailTransport {
  readonly sent: Array<EmailMessage & { from: string }> = [];
  async send(message: EmailMessage & { from: string }): Promise<void> {
    this.sent.push(message);
  }
  clear(): void {
    this.sent.length = 0;
  }
  lastTo(to: string): (EmailMessage & { from: string }) | undefined {
    return [...this.sent].reverse().find((m) => m.to === to);
  }
}
