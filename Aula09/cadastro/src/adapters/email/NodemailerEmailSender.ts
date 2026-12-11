import nodemailer, { type Transporter } from 'nodemailer';
import type { EmailSender } from '../../application/ports/EmailSender.js';

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
}

/**
 * HEXAGONAL: adaptador secundário — estratégia "nodemailer".
 * Este é o ÚNICO arquivo do projeto que importa `nodemailer`.
 */
export class NodemailerEmailSender implements EmailSender {
  private readonly transporter: Transporter;

  constructor(private readonly config: SmtpConfig) {
    this.transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: { user: config.user, pass: config.pass },
    });
  }

  async sendVerificationCode(to: { name: string; email: string }, code: string): Promise<void> {
    await this.sendCodeEmail(
      to,
      'Seu código de verificação',
      `Olá, ${to.name}! Seu código de verificação é: ${code}`,
      `<p>Olá, ${to.name}!</p><p>Seu código de verificação é: <strong>${code}</strong></p>`,
    );
  }

  async sendLoginCode(to: { name: string; email: string }, code: string): Promise<void> {
    await this.sendCodeEmail(
      to,
      'Seu código de login (2FA)',
      `Olá, ${to.name}! Seu código de acesso em duas etapas é: ${code} (válido por 60 segundos).`,
      `<p>Olá, ${to.name}!</p><p>Seu código de acesso em duas etapas é: <strong>${code}</strong> (válido por 60 segundos).</p>`,
    );
  }

  private async sendCodeEmail(
    to: { name: string; email: string },
    subject: string,
    text: string,
    html: string,
  ): Promise<void> {
    const info = await this.transporter.sendMail({
      from: this.config.from,
      to: `"${to.name}" <${to.email}>`,
      subject,
      text,
      html,
    });

    const previewUrl = nodemailer.getTestMessageUrl(info);
    if (previewUrl) {
      console.log(`E-mail enviado. Pré-visualização: ${previewUrl}`);
    }
  }
}
