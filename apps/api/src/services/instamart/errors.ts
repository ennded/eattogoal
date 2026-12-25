/**
 * A failed Swiggy call. The message never holds tokens, codes or response bodies, so it is safe to log.
 * - auth: the access token was refused (401). Refresh once, then reconnect.
 * - reconnect: the session is gone (419, or a refused refresh token). The user must connect again.
 * - unavailable: Swiggy is down, slow or rate limited, after retries.
 * - uncertain: an order was sent, but its answer was lost. It may or may not exist. Never send it again.
 * - rejected: Swiggy answered with a clear "no" (bad input or a domain failure like out of stock).
 */
export type InstamartErrorKind = 'auth' | 'reconnect' | 'unavailable' | 'uncertain' | 'rejected';

export class InstamartError extends Error {
  readonly kind: InstamartErrorKind;

  constructor(kind: InstamartErrorKind, message: string) {
    super(message);
    this.name = 'InstamartError';
    this.kind = kind;
  }
}
