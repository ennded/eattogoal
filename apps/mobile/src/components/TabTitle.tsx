import { StyleSheet, Text } from 'react-native';
import { colors, fontFamily, fontSize } from '../theme/tokens';

/** The large title at the top of a tab. */
export function TabTitle({ children }: { children: string }) {
  return (
    <Text style={styles.title} accessibilityRole="header">
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  title: { fontFamily: fontFamily.extrabold, fontSize: fontSize.screenTitle, color: colors.ink },
});
