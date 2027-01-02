import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { RefreshCw, Stethoscope } from 'lucide-react-native';
import { colors, fontFamily, radius, text } from '../theme/tokens';
import { Screen } from './Screen';

interface DoctorMessageProps {
  header: ReactNode;
  footer: ReactNode;
  /** Why we ask to see a doctor. */
  why: string;
  next: string;
}

/** Mockup 12b: a kind doctor message instead of a plan. */
export function DoctorMessage({ header, footer, why, next }: DoctorMessageProps) {
  return (
    <Screen gap={20} paddingTop={40} header={header} footer={footer}>
      <View style={styles.circle}>
        <Stethoscope size={36} color={colors.primary} strokeWidth={2} />
      </View>

      <View style={{ gap: 10 }}>
        <Text style={{ ...text.title, fontSize: 26, lineHeight: 31 }} accessibilityRole="header">
          Let's check with your doctor first
        </Text>
        <Text style={{ fontFamily: fontFamily.regular, fontSize: 16, lineHeight: 25, color: colors.ink }}>
          {why}
        </Text>
        <Text style={{ fontFamily: fontFamily.regular, fontSize: 15, lineHeight: 23, color: colors.inkSoft }}>
          This is not about anything being wrong. It helps us know if a plan is right for you.
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={{ fontFamily: fontFamily.bold, fontSize: 15, color: colors.ink }}>What you can do now</Text>
        <View style={styles.item}>
          <RefreshCw size={22} color={colors.primary} strokeWidth={2} />
          <Text style={styles.itemText}>{next}</Text>
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  circle: { width: 72, height: 72, borderRadius: 36, backgroundColor: colors.primaryTint, alignItems: 'center', justifyContent: 'center' },
  card: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, borderRadius: radius.cardLarge, padding: 16, gap: 14 },
  item: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  itemText: { flex: 1, fontFamily: fontFamily.regular, fontSize: 14, lineHeight: 20, color: colors.ink },
});
