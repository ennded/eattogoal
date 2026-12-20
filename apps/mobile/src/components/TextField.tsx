import { forwardRef, useState, type ComponentRef } from 'react';
import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { colors, fontFamily, radius, sizes, spacing, text } from '../theme/tokens';

interface TextFieldProps extends Omit<TextInputProps, 'style'> {
  label: string;
  error?: string;
  /** Fixed text shown before the input, for example "+91". */
  prefix?: string;
}

/** 56 px field, 12 px radius, 2 px green border while focused, red border and message on error. */
export const TextField = forwardRef<ComponentRef<typeof TextInput>, TextFieldProps>(function TextField(
  { label, error, prefix, onFocus, onBlur, ...inputProps },
  ref,
) {
  const [focused, setFocused] = useState(false);
  const hasError = Boolean(error);
  const borderColor = hasError ? colors.danger : focused ? colors.primary : colors.line;
  // The border is always 2 px wide, so the field never changes size when it gets focus.
  const borderWidth = focused || hasError ? 2 : 1;
  const extraPadding = 2 - borderWidth;

  return (
    <View style={styles.wrapper}>
      <Text style={text.label}>{label}</Text>
      <View
        style={[
          styles.box,
          { borderColor, borderWidth, paddingHorizontal: extraPadding },
        ]}
      >
        {prefix ? (
          <View style={styles.prefix}>
            <Text style={styles.prefixText}>{prefix}</Text>
          </View>
        ) : null}
        <TextInput
          ref={ref}
          accessibilityLabel={label}
          placeholderTextColor={colors.inkSoft}
          selectionColor={colors.primary}
          cursorColor={colors.primary}
          {...inputProps}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          style={styles.input}
        />
      </View>
      {hasError ? (
        <Text style={text.error} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  wrapper: { gap: spacing.xs },
  box: {
    flexDirection: 'row',
    height: sizes.field,
    backgroundColor: colors.card,
    borderRadius: radius.input,
    overflow: 'hidden',
  },
  prefix: {
    paddingHorizontal: 14,
    justifyContent: 'center',
    borderRightWidth: 1,
    borderRightColor: colors.line,
  },
  prefixText: { fontFamily: fontFamily.bold, fontSize: 16, color: colors.ink },
  input: {
    flex: 1,
    paddingHorizontal: 14,
    ...text.input,
    letterSpacing: 0.5,
  },
});
