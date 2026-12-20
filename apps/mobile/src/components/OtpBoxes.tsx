import { forwardRef, useState, type ComponentRef } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { colors, fontFamily, fontSize, radius, sizes, spacing } from '../theme/tokens';

export const OTP_LENGTH = 6;

interface OtpBoxesProps {
  value: string;
  onChange: (code: string) => void;
  hasError?: boolean;
  autoFocus?: boolean;
  editable?: boolean;
}

/** Keeps only digits and cuts to 6, so typing, pasting and SMS autofill all end up the same. */
export function cleanOtp(input: string): string {
  return input.replace(/\D/g, '').slice(0, OTP_LENGTH);
}

/**
 * 6 boxes driven by ONE invisible text input laid over them.
 * One input is the most reliable way to get auto-advance, backspace, paste and SMS autofill on Android:
 * the boxes only draw what the input holds.
 */
export const OtpBoxes = forwardRef<ComponentRef<typeof TextInput>, OtpBoxesProps>(function OtpBoxes(
  { value, onChange, hasError = false, autoFocus = false, editable = true },
  ref,
) {
  const [focused, setFocused] = useState(false);
  const activeIndex = Math.min(value.length, OTP_LENGTH - 1);

  return (
    <View style={styles.wrapper}>
      <View style={[styles.row, styles.noTouch]}>
        {Array.from({ length: OTP_LENGTH }, (_, index) => {
          const digit = value[index];
          const isActive = focused && index === activeIndex;
          return (
            <View
              key={index}
              style={[
                styles.box,
                hasError && styles.boxError,
                isActive && !hasError && styles.boxActive,
              ]}
            >
              {digit ? (
                <Text style={styles.digit}>{digit}</Text>
              ) : isActive ? (
                <View style={styles.cursor} />
              ) : null}
            </View>
          );
        })}
      </View>
      <TextInput
        ref={ref}
        testID="otp-input"
        accessibilityLabel="6-digit code"
        value={value}
        onChangeText={(text) => onChange(cleanOtp(text))}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        keyboardType="number-pad"
        inputMode="numeric"
        maxLength={OTP_LENGTH + 4}
        autoComplete="sms-otp"
        textContentType="oneTimeCode"
        autoFocus={autoFocus}
        editable={editable}
        caretHidden
        contextMenuHidden={false}
        style={styles.hiddenInput}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  wrapper: { height: sizes.otpBox },
  noTouch: { pointerEvents: 'none' },
  row: { flexDirection: 'row', gap: spacing.xs, height: sizes.otpBox },
  box: {
    flex: 1,
    height: sizes.otpBox,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.input,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxActive: { borderWidth: 2, borderColor: colors.primary },
  boxError: { borderWidth: 2, borderColor: colors.danger },
  digit: { fontFamily: fontFamily.extrabold, fontSize: fontSize.otpDigit, color: colors.ink },
  cursor: { width: 2, height: 26, backgroundColor: colors.primary },
  // Same size as the row, fully transparent, on top: taps and long-press paste reach it.
  hiddenInput: { ...StyleSheet.absoluteFill, opacity: 0.02, color: 'transparent' },
});
