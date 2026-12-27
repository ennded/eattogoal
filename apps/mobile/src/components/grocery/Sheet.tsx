import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';
import Animated, { SlideInDown } from 'react-native-reanimated';
import { colors, fontFamily, radius, sizes, spacing, text } from '../../theme/tokens';
import { PressableScale } from '../PressableScale';

interface SheetProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  /** Android's back button, when it should not close the sheet. */
  onBack?: () => void;
  children: ReactNode;
  testID: string;
}

/** A bottom sheet like the swap sheet, lifted above the keyboard. Mounted only while open. */
export function Sheet({ title, subtitle, onClose, onBack = onClose, children, testID }: SheetProps) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onBack}>
      <KeyboardAvoidingView
        style={styles.root}
        behavior="padding"
        enabled={Platform.OS === 'android' || Platform.OS === 'ios'}
      >
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" testID={`${testID}-backdrop`} />
        <Animated.View
          entering={SlideInDown.duration(260)}
          style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing.md) + spacing.xs }]}
          accessibilityViewIsModal
          testID={testID}
        >
          <View style={styles.handle} />
          <View style={styles.header}>
            <View style={styles.headerText}>
              <Text style={styles.title} accessibilityRole="header">
                {title}
              </Text>
              {subtitle ? <Text style={text.small}>{subtitle}</Text> : null}
            </View>
            <PressableScale onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" style={styles.close} testID={`${testID}-x`}>
              <X size={20} color={colors.ink} strokeWidth={2} />
            </PressableScale>
          </View>
          {children}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(20,32,26,0.45)' },
  sheet: {
    // A long list gets shorter when the keyboard is open.
    flexShrink: 1,
    backgroundColor: colors.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 10,
    paddingHorizontal: sizes.screenPadding,
    gap: spacing.md,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 4, backgroundColor: colors.line },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  headerText: { flex: 1, gap: 2 },
  title: { fontFamily: fontFamily.bold, fontSize: 20, color: colors.ink },
  close: {
    width: sizes.touchLarge,
    height: sizes.touchLarge,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
