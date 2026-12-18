import { Logger } from '@nestjs/common';

/** Sends a text message to a mobile phone. */
export abstract class SmsSender {
  /** False when no SMS service is configured: nothing can be texted. */
  abstract readonly available: boolean;
  /** Resolves once the service accepted the message; rejects otherwise. */
  abstract send(to: string, message: string): Promise<void>;
}

export class SmsNotSentError extends Error {}

/**
 * SMS_DRIVER=service: the internal SMS service the classic results
 * page uses.
 * Same request: POST JSON { to, message } with the key in X-Internal-Api-Key;
 * any 2xx is a message accepted.
 */
export class ServiceSms extends SmsSender {
  readonly available = true;

  constructor(
    private readonly url: string,
    private readonly apiKey: string,
  ) {
    super();
  }

  async send(to: string, message: string): Promise<void> {
    let response: Response;
    try {
      response = await fetch(this.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Api-Key': this.apiKey,
        },
        body: JSON.stringify({ to, message }),
        // Classic waits 20 seconds at most for the answer.
        signal: AbortSignal.timeout(20_000),
      });
    } catch (error) {
      throw new SmsNotSentError(`SMS service not reached: ${String(error)}`);
    }
    if (!response.ok) {
      throw new SmsNotSentError(`SMS service answered ${response.status}`);
    }
  }
}

/**
 * SMS_DRIVER=log: prints the message instead of sending it, so a developer
 * can read the code from the backend's output. Never used in production,
 * where that would put verification codes in the logs.
 */
export class LogSms extends SmsSender {
  readonly available = true;
  private readonly logger = new Logger('Sms');

  send(to: string, message: string): Promise<void> {
    this.logger.log(`[not sent] to=${to}\n${message}`);
    return Promise.resolve();
  }
}

/** SMS_DRIVER=none: nothing can be texted; pages offer email only. */
export class NoSms extends SmsSender {
  readonly available = false;

  send(): Promise<void> {
    return Promise.reject(new SmsNotSentError('No SMS driver is configured'));
  }
}
