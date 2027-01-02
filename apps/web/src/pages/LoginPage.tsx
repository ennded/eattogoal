import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LEGAL_PATHS, PHONE_NUMBER_NOTE } from '@eat2goal/shared';
import { Lock } from 'lucide-react';
import { Button } from '../components/Button';
import { FlowHeader } from '../components/FlowHeader';
import { GoogleSignIn } from '../components/GoogleSignIn';
import { LoginMethodsProblem } from '../components/LoginMethodsProblem';
import { PhoneShell } from '../components/PhoneShell';
import { finishLogin, type LoginResult, type LoginState } from '../lib/afterLogin';
import { getGoogleClientId } from '../lib/googleIdentity';
import { useLoginMethods } from '../lib/loginMethods';

/** Login requests carry no old login, so not apiPost. */
async function postAuth(path: string, body: object): Promise<unknown> {
  const response = await fetch(`/api/v1/auth${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
  if (!response.ok) throw new Error(data?.error?.message ?? 'Something went wrong. Please try again.');
  return data;
}

export function LoginPage() {
  const navigate = useNavigate();
  const toAdmin = (useLocation().state as LoginState | null)?.toAdmin;
  const methods = useLoginMethods();
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState<'phone' | 'google' | null>(null);
  const [error, setError] = useState('');
  const [googleError, setGoogleError] = useState('');
  // Google's own button could not be loaded.
  const [googleMissing, setGoogleMissing] = useState(false);

  // Only what the server has on and this page can do.
  const withPhone = methods.data?.phone === true;
  const withGoogle = methods.data?.google === true && getGoogleClientId() !== null;

  const formatted = `+91${phone}`;
  const isValid = /^\+91[6-9]\d{9}$/.test(formatted);

  async function handleSend() {
    if (!isValid) return;
    setLoading('phone');
    setError('');
    try {
      await postAuth('/otp/send', { phone: formatted });
      navigate('/login/otp', { state: { phone: formatted, ...(toAdmin ? { toAdmin } : {}) } satisfies LoginState });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setLoading(null);
    }
  }

  async function handleGoogle(idToken: string) {
    setLoading('google');
    setGoogleError('');
    try {
      navigate(await finishLogin((await postAuth('/google', { idToken })) as LoginResult, toAdmin));
    } catch (err) {
      setGoogleError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setLoading(null);
    }
  }

  return (
    <PhoneShell>
      <FlowHeader label="Step 1 of 3" onBack={() => navigate(-1)} />

      <div className="flex flex-1 flex-col gap-6 px-5 pt-7">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-[28px] font-extrabold leading-[1.2] text-ink">Save your plan</h1>
          {(withPhone || withGoogle) && (
            <p className="text-[15px] leading-normal text-ink-soft">
              {withPhone ? 'We will send a 6-digit code to your phone. No password to remember.' : 'Sign in with your Google account. No new password to remember.'}
            </p>
          )}
        </div>

        {methods.isPending ? (
          <p role="status" className="text-[15px] text-ink-soft">
            Loading…
          </p>
        ) : !withPhone && !withGoogle ? (
          <LoginMethodsProblem failed={methods.isError} busy={methods.isFetching} onRetry={() => void methods.refetch()} />
        ) : null}

        {withPhone && (
          <>
            <div className="flex flex-col gap-2">
              <label className="text-sm font-semibold text-ink" htmlFor="phone">
                Phone number
              </label>
              <div className="flex h-14 overflow-hidden rounded-xl border-2 border-line bg-card focus-within:border-primary">
                <span className="flex items-center border-r border-line px-3.5 text-base font-bold text-ink">
                  +91
                </span>
                <input
                  id="phone"
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  placeholder="98765 43210"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))}
                  className="min-w-0 flex-1 bg-transparent px-3.5 text-[17px] font-semibold tracking-[0.5px] text-ink placeholder:font-normal placeholder:text-muted focus:outline-none"
                />
              </div>
              {error && (
                <p role="alert" className="text-sm text-danger">
                  {error}
                </p>
              )}
            </div>

            <Button size="lg" className="w-full" disabled={!isValid || loading !== null} onClick={() => void handleSend()}>
              {loading === 'phone' ? 'Sending code…' : 'Send code'}
            </Button>
          </>
        )}

        {withPhone && withGoogle && (
          <div className="flex items-center gap-3 text-[13px] text-ink-soft">
            <span className="h-px flex-1 bg-line" />
            or
            <span className="h-px flex-1 bg-line" />
          </div>
        )}

        {withGoogle && (
          <div className="flex flex-col gap-3">
            {googleMissing ? (
              <Button
                variant="secondary"
                size="lg"
                className="w-full"
                onClick={() => {
                  setGoogleError('');
                  setGoogleMissing(false);
                }}
              >
                Try Google again
              </Button>
            ) : (
              <GoogleSignIn
                onToken={(idToken) => void handleGoogle(idToken)}
                onError={(err) => {
                  setGoogleError(err instanceof Error ? err.message : 'Google could not be loaded.');
                  setGoogleMissing(true);
                }}
              />
            )}
            {loading === 'google' && (
              <p role="status" className="text-center text-sm text-ink-soft">
                Signing in…
              </p>
            )}
            {googleError && (
              <p role="alert" className="text-sm text-danger">
                {googleError}
              </p>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-col items-center gap-2.5 px-5 pb-8 pt-4">
        {withPhone && (
          <div className="flex items-center gap-1.5 text-[13px] text-ink-soft">
            <Lock size={16} aria-hidden="true" />
            {PHONE_NUMBER_NOTE}
          </div>
        )}
        <p className="text-center text-[13px] leading-normal text-ink-soft">
          By continuing, you agree to our{' '}
          <Link to={LEGAL_PATHS.terms} className="font-bold text-primary underline">
            Terms
          </Link>{' '}
          and{' '}
          <Link to={LEGAL_PATHS.privacy} className="font-bold text-primary underline">
            Privacy policy
          </Link>
          .
        </p>
      </div>
    </PhoneShell>
  );
}
