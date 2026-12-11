/**
 * HEXAGONAL: porta de saída (driven port) para envio de e-mail.
 *
 * Ela fala a língua do NEGÓCIO ("envie o código de verificação para este
 * usuário" / "envie o código de login"), não a da ferramenta.
 */
export interface EmailSender {
  sendVerificationCode(to: { name: string; email: string }, code: string): Promise<void>;
  sendLoginCode(to: { name: string; email: string }, code: string): Promise<void>;
}
