import { Linking } from 'react-native';
import { LEGAL_PATHS, type LegalPage } from '@eat2goal/shared';
import { getWebUrl } from '../config';

/** Opens the Terms or the Privacy policy in the browser. False: no web address is set, or the phone could not open it. */
export async function openLegalPage(page: LegalPage): Promise<boolean> {
  const web = getWebUrl();
  if (!web) return false;
  try {
    await Linking.openURL(`${web}${LEGAL_PATHS[page]}`);
    return true;
  } catch {
    return false;
  }
}
