import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation } from '@tanstack/react-query';
import { RefreshCw, Stethoscope } from 'lucide-react-native';
import { Button } from '../../../src/components/Button';
import { FlowHeader } from '../../../src/components/FlowHeader';
import { Screen } from '../../../src/components/Screen';
import { logout } from '../../../src/lib/authService';
import { colors, fontFamily, radius, text } from '../../../src/theme/tokens';

/** Mockup 12b. Shown when the API says the health check is out of scope: a doctor message, not a plan. */
export default function DoctorScreen() {
  const router = useRouter();
  const signOut = useMutation({ mutationFn: logout });
  // The back arrow, Android back and the button do the same: go back to the health check to change the answers.
  const changeAnswers = () => router.dismissTo('/about-you/health-check');

  return (
    <Screen
      gap={20}
      paddingTop={40}
      header={<FlowHeader onBack={changeAnswers} />}
      footer={
        <>
          <Button title="Change my answers" onPress={changeAnswers} testID="doctor-change" />
          <Pressable
            testID="doctor-logout"
            accessibilityRole="link"
            accessibilityLabel="Log out"
            onPress={() => signOut.mutate()}
            disabled={signOut.isPending}
            style={styles.link}
          >
            <Text style={styles.linkText}>Log out</Text>
          </Pressable>
        </>
      }
    >
      <View style={styles.circle}>
        <Stethoscope size={36} color={colors.primary} strokeWidth={2} />
      </View>

      <View style={{ gap: 10 }}>
        <Text style={{ ...text.title, fontSize: 26, lineHeight: 31 }} accessibilityRole="header">
          Let's check with your doctor first
        </Text>
        <Text style={{ fontFamily: fontFamily.regular, fontSize: 16, lineHeight: 25, color: colors.ink }}>
          Thank you for telling us. With a health condition, your calories and protein should be set by a doctor or a registered dietitian who knows
          you.
        </Text>
        <Text style={{ fontFamily: fontFamily.regular, fontSize: 15, lineHeight: 23, color: colors.inkSoft }}>
          This is not about anything being wrong. It's how we keep every plan safe.
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={{ fontFamily: fontFamily.bold, fontSize: 15, color: colors.ink }}>What you can do now</Text>
        <View style={styles.item}>
          <RefreshCw size={22} color={colors.primary} strokeWidth={2} />
          <Text style={styles.itemText}>Come back with your doctor's numbers, or change your answers if your situation changes.</Text>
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
  link: { height: 44, alignItems: 'center', justifyContent: 'center' },
  linkText: { fontFamily: fontFamily.semibold, fontSize: 14, color: colors.inkSoft, textDecorationLine: 'underline' },
});
