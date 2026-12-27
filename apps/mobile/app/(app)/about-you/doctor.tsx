import { Pressable, StyleSheet, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation } from '@tanstack/react-query';
import { Button } from '../../../src/components/Button';
import { FlowHeader } from '../../../src/components/FlowHeader';
import { DoctorMessage } from '../../../src/components/DoctorMessage';
import { logout } from '../../../src/lib/authService';
import { colors, fontFamily } from '../../../src/theme/tokens';

/** Mockup 12b. Shown when the API says the health check is out of scope: a doctor message, not a plan. */
export default function DoctorScreen() {
  const router = useRouter();
  const signOut = useMutation({ mutationFn: logout });
  // The back arrow, Android back and the button do the same: go back to the health check to change the answers.
  const changeAnswers = () => router.dismissTo('/about-you/health-check');

  return (
    <DoctorMessage
      why="Thank you for telling us. With a health condition, your calories and protein should be set by a doctor or a registered dietitian who knows you."
      next="Come back with your doctor's numbers, or change your answers if your situation changes."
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
          {/* These users have no Profile tab, so this is their way to delete everything. */}
          <Pressable testID="doctor-delete" accessibilityRole="link" accessibilityLabel="Delete my account" onPress={() => router.push('/delete-account')} style={styles.link}>
            <Text style={styles.linkText}>Delete my account</Text>
          </Pressable>
        </>
      }
    />
  );
}

const styles = StyleSheet.create({
  link: { height: 44, alignItems: 'center', justifyContent: 'center' },
  linkText: { fontFamily: fontFamily.semibold, fontSize: 14, color: colors.inkSoft, textDecorationLine: 'underline' },
});
