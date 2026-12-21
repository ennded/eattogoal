import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { colors, fontFamily, radius } from '../theme/tokens';

export const MIN_AGE = 18;
export const MAX_AGE = 120;
const FALLBACK_AGE = 27;

interface AgePickerProps {
  value: number | undefined;
  onChange: (age: number | undefined) => void;
}

/** Age card (mockup 07): a big number you can type, with the neighbours above and below tappable. */
export function AgePicker({ value, onChange }: AgePickerProps) {
  const center =
    typeof value === 'number' && Number.isFinite(value) ? Math.min(Math.max(value, MIN_AGE), MAX_AGE) : FALLBACK_AGE;

  function neighbour(offset: number, size: number, color: string) {
    const n = center + offset;
    if (n < MIN_AGE || n > MAX_AGE) return <View style={styles.neighbourSpace} />;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Set age to ${n}`}
        onPress={() => onChange(n)}
        style={styles.neighbour}
      >
        <Text style={{ fontFamily: fontFamily.regular, fontSize: size, color }}>{n}</Text>
      </Pressable>
    );
  }

  return (
    <View style={styles.card}>
      <View style={styles.band} />
      {neighbour(-2, 16, colors.muted)}
      {neighbour(-1, 20, colors.inkSoft)}
      <View style={styles.centerRow}>
        <TextInput
          accessibilityLabel="Age"
          testID="age-input"
          value={typeof value === 'number' ? String(value) : ''}
          onChangeText={(text) => {
            const digits = text.replace(/\D/g, '').slice(0, 3);
            onChange(digits === '' ? undefined : Number(digits));
          }}
          placeholder={String(FALLBACK_AGE)}
          placeholderTextColor={colors.muted}
          keyboardType="number-pad"
          inputMode="numeric"
          maxLength={3}
          selectionColor={colors.primary}
          style={styles.input}
        />
        <Text style={styles.years}>years</Text>
      </View>
      {neighbour(1, 20, colors.inkSoft)}
      {neighbour(2, 16, colors.muted)}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    height: 196,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.cardLarge,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  band: {
    position: 'absolute',
    left: 16,
    right: 16,
    top: '50%',
    height: 48,
    marginTop: -24,
    backgroundColor: colors.primaryTint,
    borderRadius: radius.input,
  },
  neighbour: { minWidth: 44, height: 30, alignItems: 'center', justifyContent: 'center' },
  neighbourSpace: { height: 30 },
  centerRow: { height: 48, flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: {
    width: 84,
    padding: 0,
    textAlign: 'center',
    fontFamily: fontFamily.extrabold,
    fontSize: 32,
    color: colors.ink,
  },
  years: { fontFamily: fontFamily.semibold, fontSize: 15, color: colors.inkSoft },
});
