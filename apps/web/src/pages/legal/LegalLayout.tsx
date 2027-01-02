import { useEffect, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CONTACT_EMAIL, LEGAL_PATHS, LEGAL_UPDATED, OWNER_NAME } from '@eat2goal/shared';
import { PhoneShell } from '../../components/PhoneShell';

const linkClasses = 'font-bold text-primary underline';

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5 rounded-2xl border border-line bg-card p-4 text-sm leading-normal text-ink">
      <h2 className="text-[15px] font-bold">{title}</h2>
      {children}
    </section>
  );
}

export function LegalList({ rows }: { rows: readonly ReactNode[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {rows.map((row, index) => (
        <li key={index} className="flex gap-3">
          <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary" aria-hidden="true" />
          <span className="min-w-0">{row}</span>
        </li>
      ))}
    </ul>
  );
}

export function PageLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className={linkClasses}>
      {children}
    </Link>
  );
}

export function EmailLink() {
  return (
    <a href={`mailto:${CONTACT_EMAIL}`} className={linkClasses}>
      {CONTACT_EMAIL}
    </a>
  );
}

/** One public text page, in the style of /delete-account. */
export function LegalLayout({ title, intro, other, children }: { title: string; intro: string; other: keyof typeof LEGAL_PATHS; children: ReactNode }) {
  useEffect(() => {
    const before = document.title;
    document.title = `${title} - Eat2Goal`;
    window.scrollTo(0, 0);
    return () => {
      document.title = before;
    };
  }, [title]);

  return (
    <PhoneShell>
      <main className="flex flex-1 flex-col gap-4 px-5 pb-8 pt-8">
        <div className="flex flex-col gap-1.5">
          <p className="text-sm font-bold text-primary">Eat2Goal</p>
          <h1 className="text-[28px] font-extrabold leading-[1.2] text-ink">{title}</h1>
          <p className="text-[13px] text-ink-soft">Last updated: {LEGAL_UPDATED}</p>
          <p className="text-[15px] leading-normal text-ink-soft">{intro}</p>
        </div>
        {children}
        <LegalSection title="Contact">
          <p>
            Eat2Goal is run by {OWNER_NAME}. Questions or complaints: <EmailLink />
          </p>
        </LegalSection>
        <Link to={LEGAL_PATHS[other]} className="flex min-h-11 items-center justify-center text-[15px] font-bold text-primary underline">
          {other === 'terms' ? 'Read our Terms' : 'Read our Privacy policy'}
        </Link>
      </main>
    </PhoneShell>
  );
}
