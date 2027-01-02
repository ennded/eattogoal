import { NEVER_SOLD_TEXT } from '@eat2goal/shared';
import { EmailLink, LegalLayout, LegalList, LegalSection, PageLink } from './LegalLayout';
import { DATA_WE_SAVE, HOW_LONG, NOT_SHARED, PROTECTION, WHO_GETS_DATA } from './privacyFacts';

/** Public. The facts about data are in privacyFacts.ts, not here. */
export function PrivacyPage() {
  return (
    <LegalLayout title="Privacy policy" intro="What we save about you, why, who else gets it, and how you can delete it." other="terms">
      <LegalSection title="What we save, and why">
        <LegalList
          rows={DATA_WE_SAVE.map(({ data, why }) => (
            <>
              <strong>{data}.</strong> {why}
            </>
          ))}
        />
      </LegalSection>

      <LegalSection title="Who else gets data">
        <p>
          {NEVER_SOLD_TEXT} {NOT_SHARED} These companies get data:
        </p>
        <LegalList
          rows={WHO_GETS_DATA.map(({ who, what }) => (
            <>
              <strong>{who}.</strong> {what}
            </>
          ))}
        />
      </LegalSection>

      <LegalSection title="How it is protected">
        <LegalList rows={PROTECTION} />
      </LegalSection>

      <LegalSection title="How long we keep it">
        <LegalList rows={HOW_LONG} />
      </LegalSection>

      <LegalSection title="See, correct or delete your data">
        <LegalList
          rows={[
            'See and correct: open Profile in the Eat2Goal app. For a copy of your data, or for anything you cannot change there, write to us.',
            <>
              Delete: use Delete my account in Profile, or <PageLink to="/delete-account">delete your account on this website</PageLink>. That page lists what is deleted and what stays.
            </>,
            <>
              Take back your consent: delete your account, or write to <EmailLink />. Without your answers we cannot make a plan.
            </>,
          ]}
        />
      </LegalSection>

      <LegalSection title="Adults only">
        <p>Eat2Goal is only for people who are 18 or older. If you think a child has an account, write to us and we will delete it.</p>
      </LegalSection>

      <LegalSection title="Changes">
        <p>When we change how we use data, we change this page and the date at the top.</p>
      </LegalSection>
    </LegalLayout>
  );
}
