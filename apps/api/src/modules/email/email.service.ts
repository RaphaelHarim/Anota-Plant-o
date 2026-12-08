import { Inject, Injectable, Logger } from '@nestjs/common';
import { ROLE_LABELS, type RoleKey } from '@anota/domain';
import { ENV, Env } from '../../config/env';
import { EMAIL_TRANSPORT, EmailMessage, EmailTransport } from './email.transport';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function layout(title: string, paragraphs: string[], cta?: { label: string; url: string }): { html: string; text: string } {
  const html = `<!doctype html><html lang="pt-BR"><body style="font-family:Arial,sans-serif;color:#111;max-width:560px;margin:auto;padding:24px">
<h2 style="margin:0 0 16px">${escapeHtml(title)}</h2>
${paragraphs.map((p) => `<p style="line-height:1.5">${escapeHtml(p)}</p>`).join('\n')}
${cta ? `<p><a href="${escapeHtml(cta.url)}" style="display:inline-block;background:#111;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none">${escapeHtml(cta.label)}</a></p><p style="font-size:12px;color:#555">Se o botão não funcionar, copie este endereço: ${escapeHtml(cta.url)}</p>` : ''}
<p style="font-size:12px;color:#555;margin-top:32px">Anota Plantão — mensagem automática, não responda.</p>
</body></html>`;
  const text = [title, '', ...paragraphs, ...(cta ? ['', `${cta.label}: ${cta.url}`] : [])].join('\n');
  return { html, text };
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(EMAIL_TRANSPORT) private readonly transport: EmailTransport,
  ) {}

  private async send(message: EmailMessage): Promise<void> {
    await this.transport.send({ ...message, from: this.env.EMAIL_FROM });
  }

  /**
   * Envia sem bloquear a resposta HTTP nem expor falhas ao cliente (evita enumeração por tempo de resposta).
   * Fase 4 migra para fila (BullMQ) com retentativas.
   */
  dispatch(message: EmailMessage): Promise<void> {
    return this.send(message).catch((err: unknown) => {
      this.logger.error({ err, subject: message.subject }, 'Falha ao enviar e-mail');
    });
  }

  invitation(to: string, args: { organizationName: string; role: RoleKey; inviterName: string; url: string; expiresAt: Date }) {
    const { html, text } = layout(
      `Convite para ${args.organizationName}`,
      [
        `${args.inviterName} convidou você para acessar ${args.organizationName} como ${ROLE_LABELS[args.role]}.`,
        `O convite expira em ${args.expiresAt.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}.`,
      ],
      { label: 'Aceitar convite', url: args.url },
    );
    return this.dispatch({ to, subject: `Convite para ${args.organizationName} — Anota Plantão`, html, text });
  }

  passwordReset(to: string, args: { url: string; ttlMinutes: number }) {
    const { html, text } = layout(
      'Redefinição de senha',
      [
        'Recebemos uma solicitação para redefinir a sua senha.',
        `O link é válido por ${args.ttlMinutes} minutos e pode ser usado uma única vez.`,
        'Se você não fez esta solicitação, ignore este e-mail. Sua senha atual continua válida.',
      ],
      { label: 'Redefinir senha', url: args.url },
    );
    return this.dispatch({ to, subject: 'Redefinição de senha — Anota Plantão', html, text });
  }

  passwordChanged(to: string) {
    const { html, text } = layout('Sua senha foi alterada', [
      'A senha da sua conta foi alterada e todas as sessões abertas foram encerradas.',
      'Se não foi você, procure imediatamente o administrador da sua organização.',
    ]);
    return this.dispatch({ to, subject: 'Senha alterada — Anota Plantão', html, text });
  }

  securityAlert(to: string, reason: string) {
    const { html, text } = layout('Alerta de segurança', [
      reason,
      'Por precaução, encerramos a sessão envolvida. Entre novamente e, se não reconhecer a atividade, altere sua senha.',
    ]);
    return this.dispatch({ to, subject: 'Alerta de segurança — Anota Plantão', html, text });
  }
}
