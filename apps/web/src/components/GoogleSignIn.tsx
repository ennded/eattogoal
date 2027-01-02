import { useEffect, useRef } from 'react';
import { showGoogleButton } from '../lib/googleIdentity';

interface Props {
  /** The value from our server that Google must put in the token. Only for deleting an account. */
  nonce?: string;
  onToken: (idToken: string) => void;
  onError: (err: unknown) => void;
}

/** Google's button. Its look and its window come from Google. */
export function GoogleSignIn({ nonce, onToken, onError }: Props) {
  const place = useRef<HTMLDivElement>(null);
  const latest = useRef({ onToken, onError });
  useEffect(() => {
    latest.current = { onToken, onError };
  });
  useEffect(() => {
    let open = true;
    showGoogleButton(place.current!, nonce, (idToken) => open && latest.current.onToken(idToken)).catch((err: unknown) => {
      if (open) latest.current.onError(err);
    });
    return () => {
      open = false;
    };
  }, [nonce]);
  return <div ref={place} className="flex min-h-11 justify-center" data-testid="google-button" />;
}
