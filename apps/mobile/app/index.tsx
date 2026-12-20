import { Redirect } from 'expo-router';
import { useAuthStore } from '../src/stores/authStore';

/** The entry route only decides where to go. The root layout waits until the login check is finished. */
export default function Index() {
  const status = useAuthStore((s) => s.status);
  return <Redirect href={status === 'signedIn' ? '/home' : '/login'} />;
}
