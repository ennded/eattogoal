import type { ReactNode } from 'react';

/**
 * Phone-width column. Full width on a phone; on desktop it is centred at 390 px
 * (the mockup width) on a soft green backdrop.
 */
export function PhoneShell({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className="min-h-dvh bg-desk">
      <div
        className={[
          'mx-auto flex min-h-dvh w-full max-w-[390px] flex-col bg-page md:border-x md:border-line',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {children}
      </div>
    </div>
  );
}
