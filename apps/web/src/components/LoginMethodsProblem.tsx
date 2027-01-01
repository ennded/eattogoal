import { Button } from './Button';

interface Props {
  /** True: the server did not answer. False: it did, but no method works here. */
  failed: boolean;
  busy: boolean;
  onRetry: () => void;
}

/** Shown in place of the login buttons, so that there is never a button that cannot work. */
export function LoginMethodsProblem({ failed, busy, onRetry }: Props) {
  return (
    <div className="flex flex-col gap-3">
      <p role="alert" className="text-[15px] leading-normal text-ink">
        {failed ? 'We could not load this. Check your connection and try again.' : 'This is not available right now. Please try again later.'}
      </p>
      <Button type="button" size="lg" className="w-full" disabled={busy} onClick={onRetry}>
        {busy ? 'Loading…' : 'Try again'}
      </Button>
    </div>
  );
}
