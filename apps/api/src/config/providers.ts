import type { Env } from './env.js';
import { MockGoalParser, type GoalParser } from '../services/goal/GoalParser.js';
import { RealGoogleVerifier, type GoogleVerifier } from '../services/google/GoogleVerifier.js';
import { ConsoleSmsProvider, type SmsProvider } from '../services/sms/SmsProvider.js';

export interface Providers {
  /** Missing: phone login is off. */
  smsProvider?: SmsProvider;
  /** Missing: Google login is off. */
  googleVerifier?: GoogleVerifier;
  /** Missing: a typed goal is off. */
  goalParser?: GoalParser;
}

/** The outside services this API may use. Throws when production would run with one that is only for development. */
export function createProviders(env: Env): Providers {
  const production = env.NODE_ENV === 'production';

  const smsProvider = env.PHONE_LOGIN_ENABLED ? new ConsoleSmsProvider() : undefined;
  if (production && smsProvider instanceof ConsoleSmsProvider) {
    throw new Error('ConsoleSmsProvider cannot be used in production. Set a real SMS provider, or PHONE_LOGIN_ENABLED=false.');
  }

  // Accept Google tokens for the web client ID and/or the Android client ID.
  const audiences = [env.GOOGLE_CLIENT_ID, env.GOOGLE_ANDROID_CLIENT_ID].filter((id): id is string => Boolean(id));

  return {
    smsProvider,
    // Without a client ID Google login is off. Never a mock here: it would accept any text as a Google login.
    googleVerifier: audiences.length > 0 ? new RealGoogleVerifier(audiences) : undefined,
    // It only looks for keywords, so it can miss a health problem. Not safe for real users.
    goalParser: production ? undefined : new MockGoalParser(),
  };
}
