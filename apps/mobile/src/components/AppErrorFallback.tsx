import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from './Button';
import { colors, sizes, spacing, text } from '../theme/tokens';

interface AppErrorFallbackProps {
  title?: string;
  message?: string;
  actionLabel?: string;
  onRetry: () => void;
}

/** Full-screen error state: used by the root error boundary and by the startup "cannot reach server" state. */
export function AppErrorFallback({
  title = 'Something went wrong',
  message = 'The app hit an unexpected problem. Please try again.',
  actionLabel = 'Try again',
  onRetry,
}: AppErrorFallbackProps) {
  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.body}>
        <Text style={text.title} accessibilityRole="header">
          {title}
        </Text>
        <Text style={text.body}>{message}</Text>
      </View>
      <View style={styles.footer}>
        <Button title={actionLabel} onPress={onRetry} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.page },
  body: { flex: 1, justifyContent: 'center', paddingHorizontal: sizes.screenPadding, gap: spacing.xs },
  footer: { paddingHorizontal: sizes.screenPadding, paddingBottom: spacing.md },
});
