export interface SmsProvider {
  send(phone: string, message: string): Promise<void>;
  /**
   * DEV ONLY. Set to true by providers that do not send a real SMS (they just print it).
   * Only then, and only when NODE_ENV is "development", /auth/otp/send also returns the code
   * as `devOtp`. A real SMS provider leaves this undefined, so `devOtp` is never returned.
   */
  readonly exposesOtpInDev?: boolean;
}

export class ConsoleSmsProvider implements SmsProvider {
  readonly exposesOtpInDev = true;

  async send(phone: string, message: string): Promise<void> {
    console.log(`[SMS → ${phone}] ${message}`);
  }
}
