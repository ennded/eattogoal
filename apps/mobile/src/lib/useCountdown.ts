import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

/**
 * Seconds until a time, never more than `max`, even if the phone's clock was changed. It is worked out from the clock, not
 * by counting ticks, so it stays right while the app is in the background. null: not started.
 */
export function useCountdown(max: number) {
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  /** Counts down to this time (ms, like Date.now()). */
  const restart = useCallback((at: number) => {
    setEndsAt(at);
    setNow(Date.now());
  }, []);

  const seconds = endsAt === null ? null : Math.min(max, Math.max(0, Math.ceil((endsAt - now) / 1000)));
  const running = seconds !== null && seconds > 0;
  useEffect(() => {
    if (!running) return undefined;
    const update = () => setNow(Date.now());
    const timer = setInterval(update, 1000);
    const back = AppState.addEventListener('change', (state) => {
      if (state === 'active') update();
    });
    return () => {
      clearInterval(timer);
      back.remove();
    };
  }, [running]);

  return { seconds, restart };
}
