export interface GooglePayload {
  sub: string;
  email?: string;
  name?: string;
}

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
    getPayload(): { sub?: string; email?: string; name?: string } | undefined;
  }>;
}

/**
 * Verifies Google ID tokens. A token is accepted when its audience is ANY of the given client IDs
 * (for example the web client ID and the Android client ID).
 */
export class RealGoogleVerifier implements GoogleVerifier {
  private readonly audiences: string[];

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
    const client = this.createClient
      ? await this.createClient()
      : await this.defaultClient();
    const ticket = await client.verifyIdToken({ idToken, audience: this.audiences });
    const payload = ticket.getPayload();
    if (!payload?.sub) throw new Error('Invalid Google token: missing sub');
    return { sub: payload.sub, email: payload.email, name: payload.name };
  }

  private async defaultClient(): Promise<GoogleIdTokenClient> {
    const { OAuth2Client } = await import('google-auth-library');
    return new OAuth2Client(this.audiences[0]);
  }
}
