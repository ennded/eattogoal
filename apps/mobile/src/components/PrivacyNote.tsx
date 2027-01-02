import { StyleSheet, Text, View } from 'react-native';
import { BODY_DATA_NOTE } from '@eat2goal/shared';
import { Lock } from 'lucide-react-native';
import { colors, text } from '../theme/tokens';

/** What the body answers are for, with a lock icon (mockups 07 and 08). */
export function PrivacyNote() {
  return (
    <View style={styles.row}>
      <Lock size={18} color={colors.inkSoft} strokeWidth={2} />
      <Text style={text.small}>{BODY_DATA_NOTE}</Text>
    </View>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: 'row', alignItems: 'center', gap: 8 } });
