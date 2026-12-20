import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Check } from 'lucide-react-native';
import { colors, fontFamily, radius } from '../theme/tokens';

interface YesNoProps {
  question: string;
  value: boolean | null;
  onChange: (value: boolean) => void;
  testID: string;
}

/** One health question in a white card, with Yes and No pills (mockup 12). */
export function YesNo({ question, value, onChange, testID }: YesNoProps) {
  return (
    <View style={styles.card} accessibilityLabel={question}>
      <Text style={styles.question}>{question}</Text>
      <View style={styles.pills}>
        {[
          { v: true, label: 'Yes' },
          { v: false, label: 'No' },
        ].map(({ v, label }) => {
          const on = value === v;
          return (
            <Pressable
              key={label}
              testID={`${testID}-${label.toLowerCase()}`}
              accessibilityRole="button"
              accessibilityLabel={`${question} ${label}`}
              accessibilityState={{ selected: on }}
              onPress={() => {
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
                onChange(v);
              }}
              style={[styles.pill, on ? styles.on : styles.off]}
            >
              {on ? <Check size={16} color={colors.white} strokeWidth={2.5} /> : null}
              <Text style={[styles.pillText, { color: on ? colors.white : colors.ink }]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.card,
    padding: 14,
    gap: 10,
  },
  question: { fontFamily: fontFamily.semibold, fontSize: 15, lineHeight: 21, color: colors.ink },
  pills: { flexDirection: 'row', gap: 8 },
  pill: { flex: 1, height: 44, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  on: { backgroundColor: colors.primary },
  off: { borderWidth: 1, borderColor: colors.line },
  pillText: { fontFamily: fontFamily.semibold, fontSize: 15 },
});
