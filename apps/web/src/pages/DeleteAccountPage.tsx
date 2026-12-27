import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { CircleAlert, CircleCheck, Trash2 } from 'lucide-react';
import { DELETED_DATA, DELETION_IS_PERMANENT, KEPT_DATA, deletionResultSchema, type DeletionResult } from '@eat2goal/shared';
import { Button } from '../components/Button';
import { PhoneShell } from '../components/PhoneShell';
import { useAuthStore } from '../stores/authStore';

// Public: works without the app and without a login. It never says if a number has an account.

const RESEND_SECONDS = 60;

class RequestError extends Error {
  constructor(
    message: string,
    readonly code: string | undefined,
    readonly retryAfterSeconds: number | undefined,
  ) {
    super(message);
  }
}

/** Not apiFetch: that one adds a login and tries to renew it. */
async function post(path: string, body: object): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`/api/v1/account/deletion${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new RequestError('Cannot reach the server. Check your connection and try again.', undefined, undefined);
  }
  const data = (await response.json().catch(() => null)) as { error?: { message?: string; code?: string; details?: { retryAfterSeconds?: number } } } | null;
  if (!response.ok) {
    throw new RequestError(data?.error?.message ?? 'Something went wrong. Please try again.', data?.error?.code, data?.error?.details?.retryAfterSeconds);
  }
  return data;
}

function List({ title, rows }: { title: string; rows: readonly string[] }) {
  return (
    <section className="flex flex-col gap-2.5 rounded-2xl border border-line bg-card p-4">
      <h2 className="text-[15px] font-bold text-ink">{title}</h2>
      <ul className="flex flex-col gap-2">
        {rows.map((row) => (
          <li key={row} className="flex gap-3 text-sm leading-normal text-ink">
            <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary" aria-hidden="true" />
            {row}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Message({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-5 py-10 text-center" role="status">
      <div className="flex h-24 w-24 items-center justify-center rounded-full bg-primary-tint text-primary">{icon}</div>
      <h1 className="text-[22px] font-extrabold text-ink">{title}</h1>
      <div className="flex max-w-[300px] flex-col gap-2 text-[15px] leading-normal text-ink-soft">{children}</div>
    </div>
  );
}

const fieldClasses =
  'h-14 w-full rounded-xl border-2 border-line bg-card px-3.5 text-[17px] font-semibold text-ink placeholder:font-normal placeholder:text-muted focus:border-primary focus:outline-none';
const dangerClasses = 'w-full !bg-danger hover:!bg-danger/90';

export function DeleteAccountPage() {
  const [digits, setDigits] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<DeletionResult | null>(null);
  const phone = `+91${digits}`;
  const validPhone = /^[6-9]\d{9}$/.test(digits);

  useEffect(() => {
    const before = document.title;
    document.title = 'Delete your Eat2Goal account';
    return () => {
      document.title = before;
    };
  }, []);

  useEffect(() => {
    if (wait <= 0) return undefined;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const sendCode = () =>
    run(async () => {
      try {
        await post('/web/otp', { phone });
        setWait(RESEND_SECONDS);
      } catch (err) {
        // A code went out less than a minute ago: it is still good.
        if (!(err instanceof RequestError) || err.code !== 'TOO_MANY_REQUESTS') throw err;
        setWait(Math.min(RESEND_SECONDS, err.retryAfterSeconds ?? RESEND_SECONDS));
      }
      setCode('');
      setCodeSent(true);
    });

  const finish = (path: string, body: object) =>
    run(async () => {
      const answer = deletionResultSchema.parse(await post(path, body));
      if (useAuthStore.getState().user?.phone === phone) useAuthStore.getState().clearAuth();
      setResult(answer);
    });

  if (result?.status === 'deleted') {
    return (
      <PhoneShell>
        <Message icon={<CircleCheck size={40} aria-hidden="true" />} title="Done">
          <p>If this number had an Eat2Goal account, it is now deleted and logged out everywhere. You can remove the app from your phone.</p>
          {result.note && <p className="font-semibold text-ink">{result.note}</p>}
        </Message>
      </PhoneShell>
    );
  }
  if (result) {
    return (
      <PhoneShell>
        <Message icon={<CircleAlert size={40} aria-hidden="true" />} title="Not finished yet">
          <p>Your account is closed, but some data is still being deleted. Try again now, or close this page: we go on by ourselves. You don&apos;t need a new code.</p>
        </Message>
        <div className="flex flex-col gap-3 px-5 pb-7 pt-3">
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <Button size="lg" className="w-full" disabled={busy} onClick={() => void finish('/retry', { retryToken: result.retryToken })}>
            {busy ? 'Deleting…' : 'Try again'}
          </Button>
        </div>
      </PhoneShell>
    );
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!codeSent && validPhone) void sendCode();
    if (codeSent && code.length === 6) void finish('/web/confirm', { phone, code });
  };

  return (
    <PhoneShell>
      <main className="flex flex-1 flex-col gap-4 px-5 pb-8 pt-8">
        <div className="flex flex-col gap-1.5">
          <p className="text-sm font-bold text-primary">Eat2Goal</p>
          <h1 className="text-[28px] font-extrabold leading-[1.2] text-ink">Delete your account</h1>
          <p className="text-[15px] leading-normal text-ink-soft">
            You don&apos;t need the app for this. We send a code to your phone number, so nobody else can delete your account.
          </p>
        </div>

        <div className="flex items-center gap-3 rounded-2xl bg-danger/10 p-3.5">
          <Trash2 size={22} className="shrink-0 text-danger" aria-hidden="true" />
          <p className="text-[15px] font-bold leading-normal text-ink">{DELETION_IS_PERMANENT}</p>
        </div>

        <List title="What we delete" rows={DELETED_DATA} />
        <List title="What stays" rows={KEPT_DATA} />

        <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
          {codeSent ? (
            <>
              <label htmlFor="delete-code" className="text-sm font-semibold text-ink">
                6-digit code
              </label>
              <p className="text-sm leading-normal text-ink-soft">
                We sent a code to {phone}.{' '}
                <button
                  type="button"
                  className="min-h-11 font-bold text-primary"
                  disabled={busy}
                  onClick={() => {
                    setCodeSent(false);
                    setError('');
                  }}
                >
                  Change number
                </button>
              </p>
              <input
                key="code"
                id="delete-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                className={`${fieldClasses} text-center tracking-[8px]`}
              />
            </>
          ) : (
            <>
              <label htmlFor="delete-phone" className="text-sm font-semibold text-ink">
                Phone number of the account (+91)
              </label>
              <input
                key="phone"
                id="delete-phone"
                type="tel"
                inputMode="numeric"
                autoComplete="tel-national"
                maxLength={10}
                placeholder="98765 43210"
                value={digits}
                onChange={(e) => setDigits(e.target.value.replace(/\D/g, ''))}
                className={fieldClasses}
              />
            </>
          )}
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <Button type="submit" size="lg" className={dangerClasses} disabled={busy || (codeSent ? code.length !== 6 : !validPhone)}>
            {codeSent ? (busy ? 'Deleting…' : 'Delete my account for ever') : busy ? 'Sending code…' : 'Send code to delete'}
          </Button>
          {codeSent && (
            <Button type="button" variant="text" disabled={busy || wait > 0} onClick={() => void sendCode()}>
              {wait > 0 ? `Resend code in ${wait} s` : 'Resend code'}
            </Button>
          )}
        </form>

        <p className="text-[13px] leading-normal text-ink-soft">
          Do you log in with Google? Deleting such an account is not available yet. We are working on it.
        </p>
      </main>
    </PhoneShell>
  );
}
