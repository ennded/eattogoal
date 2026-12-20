import * as SecureStore from 'expo-secure-store';

// The refresh token lives ONLY here (Android Keystore / iOS Keychain). Never AsyncStorage.
const REFRESH_TOKEN_KEY = 'eat2goal.refreshToken';

export async function getRefreshToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
  } catch {
    // An unreadable keystore entry is treated as "no session".
    return null;
  }
}

export async function saveRefreshToken(token: string): Promise<void> {
  await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, token);
}

export async function clearRefreshToken(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY);
  } catch {
    // Nothing more we can do; the in-memory session is cleared by the caller anyway.
  }
}
