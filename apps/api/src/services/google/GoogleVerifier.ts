export interface GooglePayload {
  sub: string;
  email?: string;
  name?: string;
  /** The one-time value the app or web page asked Google to put in the token. */
  nonce?: string;
}

/** Google could not be asked for its keys: the token may be fine. */
export class GoogleUnavailableError extends Error {}

export interface GoogleVerifier {
  verify(idToken: string): Promise<GooglePayload>;
}

export class MockGoogleVerifier implements GoogleVerifier {
  async verify(idToken: string): Promise<GooglePayload> {
    // In tests the idToken acts as the Google sub so tests control the identity.
    return { sub: idToken, email: `${idToken}@test.example.com` };
  }
}

/** The small part of google-auth-library's OAuth2Client that we use (lets tests inject a fake). */
export interface GoogleIdTokenClient {
  verifyIdToken(options: { idToken: string; audience: string | string[] }): Promise<{
    getPayload(): { sub?: string; email?: string; name?: string; nonce?: string } | undefined;
  }>;
}

/**
 * Verifies Google ID tokens. A token is accepted when its audience is ANY of the given client IDs
 * (for example the web client ID and the Android client ID). google-auth-library checks signature, audience, issuer and expiry.
 */
export class RealGoogleVerifier implements GoogleVerifier {
  private readonly audiences: string[];
  /** One client for all requests: it keeps Google's public keys until they expire. */
  private client?: Promise<GoogleIdTokenClient>;

  constructor(
    audiences: string | string[],
    private readonly createClient?: () => Promise<GoogleIdTokenClient>,
  ) {
    this.audiences = (Array.isArray(audiences) ? audiences : [audiences]).filter(Boolean);
    if (this.audiences.length === 0) {
      throw new Error('RealGoogleVerifier needs at least one Google client ID');
    }
  }

  async verify(idToken: string): Promise<GooglePayload> {
    this.client ??= this.createClient ? this.createClient() : this.defaultClient();
    const client = await this.client;
    let ticket;
    try {
      ticket = await client.verifyIdToken({ idToken, audience: this.audiences });
    } catch (err) {
      // The library has no error type for this, only these words.
      if (err instanceof Error && err.message.startsWith('Failed to retrieve verification certificates')) {
        throw new GoogleUnavailableError('Google keys could not be loaded');
      }
      throw err;
    }
    const payload = ticket.getPayload();
    if (!payload?.sub) throw new Error('Invalid Google token: missing sub');
    return { sub: payload.sub, email: payload.email, name: payload.name, nonce: payload.nonce };
  }

  private async defaultClient(): Promise<GoogleIdTokenClient> {
    const { OAuth2Client } = await import('google-auth-library');
    return new OAuth2Client(this.audiences[0]);
  }
}
