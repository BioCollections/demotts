import { Logger } from '@nestjs/common';

/** Bot check on sign-in and password reset. The classic sites use reCAPTCHA. */
export abstract class CaptchaVerifier {
  /** False when no check runs, so the frontend knows not to expect a widget. */
  abstract readonly enabled: boolean;
  abstract verify(token: string | undefined, ip: string): Promise<boolean>;
}

/** CAPTCHA_PROVIDER=none: every request passes. */
export class NoCaptchaVerifier extends CaptchaVerifier {
  readonly enabled = false;
  verify(): Promise<boolean> {
    return Promise.resolve(true);
  }
}

/**
 * CAPTCHA_PROVIDER=recaptcha: asks Google whether the token the browser's
 * widget produced is genuine. The secret goes in the request body (the classic
 * pages put it in the URL). Untested: needs the site's keys.
 */
export class RecaptchaVerifier extends CaptchaVerifier {
  readonly enabled = true;
  private readonly logger = new Logger(RecaptchaVerifier.name);

  constructor(private readonly secret: string) {
    super();
  }

  async verify(
    token: string | undefined,
    ip: string,
    hosts?: string[],
  ): Promise<boolean> {
    if (!token) return false;
    try {
      const response = await fetch(
        'https://www.google.com/recaptcha/api/siteverify',
        {
          method: 'POST',
          body: new URLSearchParams({
            secret: this.secret,
            response: token,
            remoteip: ip,
          }),
          signal: AbortSignal.timeout(5000),
        },
      );
      const result = (await response.json()) as {
        success?: boolean;
        hostname?: string;
      };
      return (
        response.ok &&
        result.success === true &&
        (!hosts || hosts.includes(result.hostname ?? ''))
      );
    } catch (error) {
      // Fail closed: if Google cannot be reached, nobody signs in.
      this.logger.error(`reCAPTCHA check failed: ${String(error)}`);
      return false;
    }
  }
}
