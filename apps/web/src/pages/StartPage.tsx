import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../components/Button';
import { PhoneShell } from '../components/PhoneShell';
import { nextPage } from '../lib/afterLogin';
import { useAuthStore } from '../stores/authStore';

/**
 * After a login when the saved answers could not be loaded. It tries again, and never opens About you by itself: that would
 * look as if the answers were gone, and new ones would replace them.
 */
export function StartPage() {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  // One more with every "Try again".
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let left = false;
    nextPage().then(
      (page) => {
        if (!left) navigate(page, { replace: true });
      },
      (err: unknown) => {
        if (left) return;
        // The login ended in the meantime.
        if (!useAuthStore.getState().user) navigate('/login', { replace: true });
        else setError(err instanceof Error && err.message ? err.message : 'Something went wrong. Please try again.');
      },
    );
    return () => {
      left = true;
    };
  }, [navigate, attempt]);

  return (
    <PhoneShell>
      <div className="flex flex-1 flex-col justify-center gap-4 px-5">
        {error === null ? (
          <p role="status" className="text-center text-[15px] text-ink-soft">
            Loading your answers…
          </p>
        ) : (
          <>
            <h1 className="text-2xl font-extrabold text-ink">We could not load your answers</h1>
            <p role="alert" className="text-[15px] leading-normal text-ink">
              {error}
            </p>
            <Button
              size="lg"
              className="w-full"
              onClick={() => {
                setError(null);
                setAttempt((n) => n + 1);
              }}
            >
              Try again
            </Button>
          </>
        )}
      </div>
    </PhoneShell>
  );
}
