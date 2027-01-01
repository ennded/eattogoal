import { useAuthStore, type AuthUser } from '../stores/authStore';
import { useGoalStore } from '../stores/goalStore';
import { apiGet, apiPut } from './api';

export interface LoginResult {
  accessToken: string;
  user: AuthUser;
}

/** What /login and /login/otp get along. `toAdmin`: the user came from /admin. */
export interface LoginState {
  phone?: string;
  toAdmin?: boolean;
}

/** After every login, by phone or Google: keeps the login, saves the goals that were picked before, and says which page is next. */
export async function finishLogin({ accessToken, user }: LoginResult, toAdmin = false): Promise<string> {
  useAuthStore.getState().setAuth(accessToken, user);

  const { mainGoal, addOns } = useGoalStore.getState();
  if (mainGoal) await apiPut('/profile/goals', { mainGoal, addOns }).catch(() => null);

  // Someone who came from /admin but is no admin goes back there too: the page shows their account ID.
  if (toAdmin || user.role === 'admin') return '/admin';
  try {
    const profile = (await apiGet('/profile')) as { aboutYouComplete?: boolean; healthEligible?: boolean };
    if (!profile.aboutYouComplete) return '/about-you';
    return profile.healthEligible === false ? '/about-you/doctor' : '/';
  } catch {
    // 404 means no profile yet: start the About You flow
    return '/about-you';
  }
}
