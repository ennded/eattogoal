import { useState, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Button } from '../components/Button';
import { useAuthStore } from '../stores/authStore';
import { useGoalStore } from '../stores/goalStore';
import { apiPut, apiGet } from '../lib/api';

interface LocationState {
  phone?: string;
}

interface ProfileResponse {
  aboutYouComplete?: boolean;
  healthEligible?: boolean;
}

export function OtpVerifyPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const phone = (location.state as LocationState)?.phone ?? '';

  const { setAuth } = useAuthStore();
  const { mainGoal, addOns } = useGoalStore();

  const [digits, setDigits] = useState(['', '', '', '', '', '']);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const inputs = useRef<Array<HTMLInputElement | null>>([]);

  const code = digits.join('');
  const isComplete = code.length === 6;

  function handleDigit(index: number, value: string) {
    const digit = value.replace(/\D/g, '').slice(-1);
    const next = [...digits];
    next[index] = digit;
    setDigits(next);
    if (digit && index < 5) {
      inputs.current[index + 1]?.focus();
    }
  }

  function handleKeyDown(index: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      inputs.current[index - 1]?.focus();
    }
  }

  async function handleVerify() {
    if (!isComplete || !phone) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/v1/auth/otp/verify', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, code }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        throw new Error(body?.error?.message ?? 'OTP verification failed');
      }
      const data = (await res.json()) as {
        accessToken: string;
        user: { id: string; role: 'user' | 'admin'; phone?: string };
      };
      setAuth(data.accessToken, data.user);

      // Save goals to profile if any were selected before login
      if (mainGoal) {
        await apiPut('/profile/goals', { mainGoal, addOns }).catch(() => null);
      }

      // Decide where to send the user
      const destination = await resolvePostLoginDestination();
      navigate(destination);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setLoading(false);
    }
  }

  async function resolvePostLoginDestination(): Promise<string> {
    try {
      const profile = await apiGet('/profile') as ProfileResponse;
      if (!profile.aboutYouComplete) {
        return '/about-you';
      }
      if (profile.healthEligible === false) {
        return '/about-you/doctor';
      }
      return '/';
    } catch {
      // 404 means no profile yet — start the About You flow
      return '/about-you';
    }
  }

  if (!phone) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-page px-6">
        <div className="text-center">
          <p className="text-ink-soft">No phone number found.</p>
          <Button variant="text" className="mt-3" onClick={() => navigate('/login')}>
            Go back
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-page px-6 pb-10 pt-12">
      <h1 className="mb-1 text-2xl font-bold text-ink">Enter OTP</h1>
      <p className="mb-8 text-sm text-ink-soft">
        We sent a 6-digit code to <span className="font-medium text-ink">{phone}</span>.
      </p>

      <div className="flex gap-2">
        {digits.map((digit, i) => (
          <input
            key={i}
            ref={(el) => { inputs.current[i] = el; }}
            type="text"
            inputMode="numeric"
            maxLength={1}
            value={digit}
            onChange={(e) => handleDigit(i, e.target.value)}
            onKeyDown={(e) => handleKeyDown(i, e)}
            className="h-14 w-full rounded-xl border border-line bg-card text-center text-xl font-bold text-ink focus:border-primary focus:outline-none"
            aria-label={`OTP digit ${i + 1}`}
          />
        ))}
      </div>

      {error && <p className="mt-4 text-sm text-danger">{error}</p>}

      <Button
        className="mt-6 w-full"
        disabled={!isComplete || loading}
        onClick={handleVerify}
      >
        {loading ? 'Verifying…' : 'Verify OTP'}
      </Button>

      <Button
        variant="text"
        className="mt-3 w-full"
        onClick={() => navigate('/login')}
      >
        Change number
      </Button>
    </div>
  );
}
