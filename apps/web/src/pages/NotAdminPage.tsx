import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../components/Button';
import { PhoneShell } from '../components/PhoneShell';

/** /admin for a user who is no admin. `accountId` is their own: make-admin needs it. */
export function NotAdminPage({ accountId }: { accountId: string }) {
  const navigate = useNavigate();
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(accountId);
      setCopied('yes');
    } catch {
      setCopied('failed');
    }
  }

  return (
    <PhoneShell>
      <main className="flex flex-1 flex-col justify-center gap-4 px-5 py-10">
        <h1 className="text-[28px] font-extrabold leading-[1.2] text-ink">This account is not an admin</h1>
        <p className="text-[15px] leading-normal text-ink-soft">
          Should it be one? Send this account ID to the person who runs the server. When they are done, load this page again.
        </p>
        <div className="flex flex-col gap-1 rounded-2xl border border-line bg-card p-4">
          <span className="text-sm font-semibold text-ink-soft">Your account ID</span>
          <code className="select-all break-all text-[15px] font-bold text-ink" data-testid="account-id">
            {accountId}
          </code>
        </div>
        <Button size="lg" className="w-full" onClick={() => void copy()}>
          Copy account ID
        </Button>
        <p role="status" className="min-h-5 text-center text-sm text-ink-soft">
          {copied === 'yes' ? 'Copied' : copied === 'failed' ? 'Could not copy. Select the ID and copy it yourself.' : ''}
        </p>
        <Button variant="text" onClick={() => navigate('/login', { state: { toAdmin: true } })}>
          Use another account
        </Button>
      </main>
    </PhoneShell>
  );
}
