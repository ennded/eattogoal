import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../components/Button';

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
    <div className="flex min-h-screen flex-col justify-between bg-page px-6 pb-10 pt-12">
      <div>
        <h1 className="mb-1 text-2xl font-bold text-ink">Log in to Eat2Goal</h1>
        <p className="mb-8 text-sm text-ink-soft">We&apos;ll send a 6-digit OTP to your mobile number.</p>

        <label className="mb-1 block text-sm font-medium text-ink" htmlFor="phone">
          Mobile number
        </label>
        <div className="flex overflow-hidden rounded-xl border border-line bg-card">
          <span className="flex items-center bg-page px-3 text-sm text-ink-soft">+91</span>
          <input
            id="phone"
            type="tel"
            inputMode="numeric"
            maxLength={10}
            placeholder="98765 43210"
            value={phone.replace(/^\+91/, '')}
            onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))}
            className="flex-1 bg-transparent px-3 py-3 text-sm text-ink placeholder:text-ink-soft focus:outline-none"
          />
        </div>

        {error && <p className="mt-3 text-sm text-danger">{error}</p>}

        <Button
          className="mt-5 w-full"
          disabled={!isValid || loading}
          onClick={handleSend}
        >
          {loading ? 'Sending OTP…' : 'Send OTP'}
        </Button>

        <div className="my-5 flex items-center gap-3">
          <div className="h-px flex-1 bg-line" />
          <span className="text-xs text-ink-soft">or</span>
          <div className="h-px flex-1 bg-line" />
        </div>

        <Button variant="secondary" className="w-full" onClick={handleGoogle}>
          Continue with Google
        </Button>
      </div>

      <p className="text-center text-xs text-ink-soft">
        By continuing, you agree to our Terms and Privacy Policy.
      </p>
    </div>
  );
}