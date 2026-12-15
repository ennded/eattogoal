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

export class RealGoogleVerifier implements GoogleVerifier {
  constructor(private readonly clientId: string) {}

  async verify(idToken: string): Promise<GooglePayload> {
    const { OAuth2Client } = await import('google-auth-library');
    const client = new OAuth2Client(this.clientId);
    const ticket = await client.verifyIdToken({ idToken, audience: this.clientId });
    const payload = ticket.getPayload();
    if (!payload?.sub) throw new Error('Invalid Google token: missing sub');
    return { sub: payload.sub, email: payload.email, name: payload.name };
  }
}
