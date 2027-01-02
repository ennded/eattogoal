import { useAuthStore, type AuthUser } from '../stores/authStore';
import { useGoalStore } from '../stores/goalStore';
import { ApiError, apiGet, apiPut } from './api';

export interface LoginResult {
  accessToken: string;
  user: AuthUser;
}

/** What /login and /login/otp get along. `toAdmin`: the user came from /admin. */
export interface LoginState {
  phone?: string;
  toAdmin?: boolean;
}

/** Where a logged-in user goes on. Only "no profile yet" opens About you. Every other error is thrown. */
export async function nextPage(): Promise<string> {
  try {
    const profile = (await apiGet('/profile')) as { aboutYouComplete?: boolean; healthEligible?: boolean };
    if (!profile.aboutYouComplete) return '/about-you';
    return profile.healthEligible === false ? '/about-you/doctor' : '/';
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return '/about-you';
    throw err;
  }
}

/** After every login, by phone or Google: keeps the login, saves the goals that were picked before, and says which page is next. */
export async function finishLogin({ accessToken, user }: LoginResult, toAdmin = false): Promise<string> {
  useAuthStore.getState().setAuth(accessToken, user);

  const { mainGoal, addOns } = useGoalStore.getState();
  if (mainGoal) await apiPut('/profile/goals', { mainGoal, addOns }).catch(() => null);

  // Someone who came from /admin but is no admin goes back there too: the page shows their account ID.
  if (toAdmin || user.role === 'admin') return '/admin';
  // The login worked, but the answers could not be loaded: /start shows that, with "Try again".
  return nextPage().catch(() => '/start');
}
