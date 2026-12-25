import { QueryClient } from '@tanstack/react-query';
import { useAuthStore } from '../stores/authStore';
import { useInstamartStore } from '../stores/instamartStore';
import { resetInstamartLinks } from './instamartService';

/** The app's one query cache: plan, grocery list, pantry, profile, targets and Swiggy status of the signed-in user. */
export const queryClient = new QueryClient({
  defaultOptions: { mutations: { retry: false }, queries: { retry: 1, refetchOnWindowFocus: false } },
});

// PRIVACY: when the session ends (Log out, or the server refuses the refresh token), or another user signs in,
// everything cached for the last user is dropped, so the next person on this phone never sees it.
useAuthStore.subscribe((state, previous) => {
  const signedOut = state.status === 'signedOut' && previous.status !== 'signedOut';
  const otherUser = Boolean(previous.user && state.user && previous.user.id !== state.user.id);
  if (signedOut || otherUser) {
    queryClient.clear();
    // The Swiggy cart fill in progress (preview, ticks, result) and the one-time Swiggy link codes.
    useInstamartStore.getState().reset();
    resetInstamartLinks();
  }
});
