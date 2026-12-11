import {
  InvalidUserDataError,
  InvalidVerificationCodeError,
  UserAlreadyVerifiedError,
} from './errors.js';

/**
 * HEXAGONAL: domínio (núcleo). A entidade `User` conhece as próprias
 * regras — o que é um cadastro válido, quando um código de verificação
 * pode ser aceito e quem está apto a autenticar — sem importar Express,
 * Nodemailer, bcryptjs, Redis nem nenhum banco.
 */
export class User {
  private constructor(
    readonly name: string,
    readonly email: string,
    private readonly _passwordHash: string,
    private verificationCode: string | null,
    private _verified: boolean,
  ) {}

  static create(name: string, email: string, passwordHash: string, verificationCode: string): User {
    if (name.trim().length < 2) {
      throw new InvalidUserDataError('O nome deve ter pelo menos 2 caracteres');
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new InvalidUserDataError('E-mail inválido');
    }
    if (!passwordHash) {
      throw new InvalidUserDataError('Hash de senha obrigatório');
    }
    return new User(name.trim(), email.toLowerCase(), passwordHash, verificationCode, false);
  }

  get passwordHash(): string {
    return this._passwordHash;
  }

  get verified(): boolean {
    return this._verified;
  }

  canAuthenticate(): boolean {
    return this._verified;
  }

  verify(code: string): void {
    if (this._verified) {
      throw new UserAlreadyVerifiedError();
    }
    if (code !== this.verificationCode) {
      throw new InvalidVerificationCodeError();
    }
    this._verified = true;
    this.verificationCode = null; // código de uso único
  }
}
