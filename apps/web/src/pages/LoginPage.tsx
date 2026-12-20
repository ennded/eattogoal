import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Chrome, Lock } from 'lucide-react';
import { Button } from '../components/Button';
import { FlowHeader } from '../components/FlowHeader';
import { PhoneShell } from '../components/PhoneShell';

export function LoginPage() {
  const navigate = useNavigate();
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const formatted = phone.startsWith('+91') ? phone : `+91${phone.replace(/^0/, '')}`;
  const isValid = /^\+91[6-9]\d{9}$/.test(formatted);

  async function handleSend() {
    if (!isValid) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/v1/auth/otp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: formatted }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        throw new Error(body?.error?.message ?? 'Failed to send OTP');
      }
      navigate('/login/otp', { state: { phone: formatted } });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogle() {
    // Google Sign-In via GIS (Google Identity Services) would be wired here.
    // For now, show a placeholder until GOOGLE_CLIENT_ID is configured.
    setError('Google login is not yet configured. Please use phone OTP.');
  }

  return (
    <PhoneShell>
      <FlowHeader label="Step 1 of 3" onBack={() => navigate(-1)} />

      <div className="flex flex-1 flex-col gap-6 px-5 pt-7">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-[28px] font-extrabold leading-[1.2] text-ink">Save your plan</h1>
          <p className="text-[15px] leading-normal text-ink-soft">
            We will send a 6-digit code to your phone. No password to remember.
          </p>
        </div>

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
              value={phone.replace(/^\+91/, '')}
              onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))}
              className="min-w-0 flex-1 bg-transparent px-3.5 text-[17px] font-semibold tracking-[0.5px] text-ink placeholder:font-normal placeholder:text-muted focus:outline-none"
            />
          </div>
          {error && <p className="text-sm text-danger">{error}</p>}
        </div>

        <Button size="lg" className="w-full" disabled={!isValid || loading} onClick={handleSend}>
          {loading ? 'Sending code…' : 'Send code'}
        </Button>

        <div className="flex items-center gap-3 text-[13px] text-ink-soft">
          <span className="h-px flex-1 bg-line" />
          or
          <span className="h-px flex-1 bg-line" />
        </div>

        <button
          type="button"
          onClick={handleGoogle}
          className="flex h-[52px] items-center justify-center gap-2.5 rounded-full border border-line bg-card text-base font-bold text-ink"
        >
          <Chrome size={22} aria-hidden="true" />
          Continue with Google
        </button>
      </div>

      <div className="flex flex-col items-center gap-2.5 px-5 pb-8 pt-4">
        <div className="flex items-center gap-1.5 text-[13px] text-ink-soft">
          <Lock size={16} aria-hidden="true" />
          We never share your number.
        </div>
        <p className="text-center text-[13px] leading-normal text-ink-soft">
          By continuing, you agree to our <strong className="text-primary">Terms</strong> and{' '}
          <strong className="text-primary">Privacy policy</strong>.
        </p>
      </div>
    </PhoneShell>
  );
}
