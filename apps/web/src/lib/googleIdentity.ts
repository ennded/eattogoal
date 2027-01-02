// Google's own sign-in button (Google Identity Services). Never log what it returns: the ID token is a login.

interface GoogleId {
  initialize: (options: { client_id: string; nonce?: string; callback: (answer: { credential?: string }) => void }) => void;
  renderButton: (parent: HTMLElement, options: { type: 'standard'; theme: 'outline'; size: 'large'; shape: 'pill'; text: 'continue_with' }) => void;
}
declare global {
  interface Window {
    google?: { accounts?: { id?: GoogleId } };
  }
}

const SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const UNREACHABLE = 'Google could not be loaded. Check your internet connection and try again.';

/** The web client ID. Null: not set, so everything about Google is hidden. */
export function getGoogleClientId(): string | null {
  return (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() || null;
}

let loading: Promise<GoogleId> | null = null;

/** Loaded only for a page that shows the button. */
function loadGoogle(): Promise<GoogleId> {
  const ready = window.google?.accounts?.id;
  if (ready) return Promise.resolve(ready);
  loading ??= new Promise<GoogleId>((resolve, reject) => {
    const script = document.createElement('script');
    const fail = () => {
      // So that the next try loads it again.
      loading = null;
      script.remove();
      reject(new Error(UNREACHABLE));
    };
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => (window.google?.accounts?.id ? resolve(window.google.accounts.id) : fail());
    script.onerror = fail;
    document.head.append(script);
  });
  return loading;
}

/** Puts Google's button in `parent`. `nonce`: the value from our server that Google must put in the token. Only for deleting an account. */
export async function showGoogleButton(parent: HTMLElement, nonce: string | undefined, onToken: (idToken: string) => void): Promise<void> {
  const clientId = getGoogleClientId();
  if (!clientId) throw new Error(UNREACHABLE);
  const google = await loadGoogle();
  google.initialize({ client_id: clientId, ...(nonce ? { nonce } : {}), callback: ({ credential }) => credential && onToken(credential) });
  parent.replaceChildren();
  google.renderButton(parent, { type: 'standard', theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with' });
}
