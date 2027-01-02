import { useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { CONTACT_EMAIL, type LegalPage } from '@eat2goal/shared';
import { openLegalPage } from '../lib/legalLinks';
import { colors, fontFamily, fontSize, sizes, text } from '../theme/tokens';

const TITLES: Record<LegalPage, string> = { terms: 'Terms', privacy: 'Privacy policy' };

/** Opens the public web pages. `problem` is the message to show when one could not be opened. */
export function useLegalPages() {
  const [failed, setFailed] = useState(false);
  return {
    open: (page: LegalPage) => void openLegalPage(page).then((opened) => setFailed(!opened)),
    problem: failed ? (
      <Text style={text.error} accessibilityRole="alert" testID="legal-error">
        {`This page could not be opened. Please try again, or write to ${CONTACT_EMAIL}.`}
      </Text>
    ) : null,
  };
}

interface Props {
  page: LegalPage;
  onOpen: (page: LegalPage) => void;
  /** A link on its own, with a full touch size. Without it: words inside a sentence. */
  row?: boolean;
}

export function LegalLink({ page, onOpen, row }: Props) {
  const press = { onPress: () => onOpen(page), accessibilityRole: 'link', testID: `open-${page}` } as const;
  if (!row) {
    return (
      <Text {...press} style={styles.link}>
        {TITLES[page]}
      </Text>
    );
  }
  return (
    <Pressable {...press} accessibilityLabel={TITLES[page]} style={styles.row}>
      <Text style={[styles.link, styles.rowText]}>{TITLES[page]}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  link: { fontFamily: fontFamily.bold, color: colors.primary, textDecorationLine: 'underline' },
  row: { minHeight: sizes.touch, alignItems: 'center', justifyContent: 'center' },
  rowText: { fontSize: fontSize.label },
});
