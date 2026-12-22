import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { colors, sizes, spacing } from '../theme/tokens';

interface ScreenProps {
  children: ReactNode;
  /** Pinned to the bottom, and lifted above the keyboard (for the main button). */
  footer?: ReactNode;
  /** Shown above the scrolling content (for the header). */
  header?: ReactNode;
  /** Space between the blocks in the body (default 24). */
  gap?: number;
  /** Space above the body (default 24). */
  paddingTop?: number;
  /** Safe-area sides to pad (default all). Tab screens leave out the bottom: the tab bar covers it. */
  edges?: readonly Edge[];
}

/** Safe area, 20 px side padding, keyboard-avoiding, scrollable body with a pinned footer. */
export function Screen({ children, footer, header, gap, paddingTop, edges }: ScreenProps) {
  return (
    <SafeAreaView style={styles.safe} edges={edges}>
      <KeyboardAvoidingView
        style={styles.flex}
        // With Android's edge-to-edge window the system no longer resizes the screen for the keyboard,
        // so "padding" is needed on both platforms.
        behavior="padding"
        enabled={Platform.OS === 'android' || Platform.OS === 'ios'}
      >
        {header ? <View style={styles.header}>{header}</View> : null}
        <ScrollView
          style={styles.flex}
          contentContainerStyle={[styles.content, gap !== undefined && { gap }, paddingTop !== undefined && { paddingTop }]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          automaticallyAdjustKeyboardInsets
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
        {footer ? <View style={styles.footer}>{footer}</View> : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.page },
  flex: { flex: 1 },
  header: { paddingHorizontal: sizes.screenPadding, paddingTop: spacing.md, paddingBottom: spacing.xs },
  content: {
    flexGrow: 1,
    paddingHorizontal: sizes.screenPadding,
    paddingTop: spacing.xl,
    // Room under the last item, so it never sits tight against the pinned button.
    paddingBottom: spacing.xl,
    gap: spacing.xl,
  },
  footer: {
    paddingHorizontal: sizes.screenPadding,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
    gap: spacing.sm,
  },
});
