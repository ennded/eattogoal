import { StyleSheet, Text, View } from 'react-native';
import { Lock } from 'lucide-react-native';
import { colors, text } from '../theme/tokens';

/** "Used only to calculate your plan. Never shared." with a lock icon (mockups 07 and 08). */
export function PrivacyNote() {
  return (
    <View style={styles.row}>
      <Lock size={18} color={colors.inkSoft} strokeWidth={2} />
      <Text style={text.small}>Used only to calculate your plan. Never shared.</Text>
    </View>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: 'row', alignItems: 'center', gap: 8 } });
