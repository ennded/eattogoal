import { useState, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { MessageSquare } from 'lucide-react';
import { Button } from '../components/Button';
import { FlowHeader } from '../components/FlowHeader';
import { PhoneShell } from '../components/PhoneShell';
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
      <PhoneShell>
        <div className="flex flex-1 items-center justify-center px-5">
          <div className="text-center">
            <p className="text-ink-soft">No phone number found.</p>
            <Button variant="text" className="mt-3" onClick={() => navigate('/login')}>
              Go back
            </Button>
          </div>
        </div>
      </PhoneShell>
    );
  }

  return (
    <PhoneShell>
      <FlowHeader label="Step 1 of 3" onBack={() => navigate('/login')} />

      <div className="flex flex-1 flex-col gap-6 px-5 pt-7">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-[28px] font-extrabold leading-[1.2] text-ink">Enter the code</h1>
          <p className="text-[15px] leading-normal text-ink-soft">
            Sent to <span className="font-semibold text-ink">{phone}</span>.{' '}
            <button
              type="button"
              onClick={() => navigate('/login')}
              className="font-bold text-primary"
            >
              Change
            </button>
          </p>
        </div>

        <div className="grid grid-cols-6 gap-2">
          {digits.map((digit, i) => (
            <input
              key={i}
              ref={(el) => {
                inputs.current[i] = el;
              }}
              type="text"
              inputMode="numeric"
              maxLength={1}
              value={digit}
              onChange={(e) => handleDigit(i, e.target.value)}
              onKeyDown={(e) => handleKeyDown(i, e)}
              className="h-[60px] w-full min-w-0 rounded-xl border border-line bg-card text-center text-2xl font-extrabold text-ink focus:border-2 focus:border-primary focus:outline-none"
              aria-label={`OTP digit ${i + 1}`}
            />
          ))}
        </div>

        {error && <p className="text-sm text-danger">{error}</p>}

        <div className="flex items-center gap-2.5 rounded-xl bg-primary-tint px-3.5 py-3 text-sm font-semibold text-primary">
          <MessageSquare size={20} aria-hidden="true" />
          Type the 6-digit code from your SMS.
        </div>
      </div>

      <div className="px-5 pb-7 pt-3">
        <Button size="lg" className="w-full" disabled={!isComplete || loading} onClick={handleVerify}>
          {loading ? 'Verifying…' : 'Verify and continue'}
        </Button>
      </div>
    </PhoneShell>
  );
}
