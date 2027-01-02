import type { Plugin } from 'vite';
import { OWNER_NAME, isOwnerNameMissing } from '@eat2goal/shared';

/** Only CI sets this to "true", because it builds the web app to test it and never publishes it. */
export const ALLOW_PLACEHOLDER = 'ALLOW_OWNER_PLACEHOLDER';

/** Throws while the Privacy policy and the Terms have no real owner name. */
export function assertOwnerName(name: string, allowed: string | undefined): void {
  if (!isOwnerNameMissing(name) || allowed === 'true') return;
  throw new Error('The Privacy policy and Terms have no owner name. Set OWNER_NAME in packages/shared/src/legal/legal.ts, then build again.');
}

/** Stops `vite build`. The development server and the tests are not checked. */
export function ownerNameCheck(): Plugin {
  return {
    name: 'eat2goal-owner-name',
    apply: 'build',
    buildStart() {
      assertOwnerName(OWNER_NAME, process.env[ALLOW_PLACEHOLDER]);
    },
  };
}
