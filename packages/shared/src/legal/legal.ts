// What the Privacy policy, the Terms and both apps share: who runs Eat2Goal, and the words of the consent.

/** The legal owner of Eat2Goal. Replace "[OWNER NAME]" with the real name: a production web build fails until then. */
export const OWNER_NAME: string = '[OWNER NAME]';
export const CONTACT_EMAIL = 'eat2goal@gmail.com';
/** Change it with every change of either page. */
export const LEGAL_UPDATED = '2 January 2027';

/** The public web pages, without login. */
export const LEGAL_PATHS = { terms: '/terms', privacy: '/privacy' } as const;
export type LegalPage = keyof typeof LEGAL_PATHS;

/** What the user agrees to. The same words on web and mobile, next to a box that is never ticked in advance. */
export const CONSENT_TEXT = 'I agree that Eat2Goal uses my body, diet, allergy and health check answers to make my plan.';
export const NEVER_SOLD_TEXT = 'We never sell your data.';
/** Next to the questions about age, height and weight. */
export const BODY_DATA_NOTE = 'Used to make your plan. Never sold.';
/** On the login screens, when phone login is on. */
export const PHONE_NUMBER_NOTE = 'We use your number only for your account and its codes.';

/** True for the placeholder, an empty name, and any other text in square brackets. */
export function isOwnerNameMissing(name: string = OWNER_NAME): boolean {
  return name.trim() === '' || /[[\]]/.test(name);
}
