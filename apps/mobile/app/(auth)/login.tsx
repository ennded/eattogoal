import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { Lock } from 'lucide-react-native';
import { z } from 'zod';
import { Button } from '../../src/components/Button';
import { FlowHeader } from '../../src/components/FlowHeader';
import { GoogleButton } from '../../src/components/GoogleButton';
import { Screen } from '../../src/components/Screen';
import { TextField } from '../../src/components/TextField';
import { waitProblem } from '../../src/lib/api';
import { loginWithGoogle, retryAfterSeconds, sendOtp } from '../../src/lib/authService';
import { isGoogleEnabled } from '../../src/lib/googleSignIn';
import { getOtpRequest } from '../../src/lib/secureStore';
import { useLoginDraftStore } from '../../src/stores/loginDraftStore';
import { cleanPhone, formatPhone } from '../../src/lib/phone';
import { colors, fontFamily, spacing, text } from '../../src/theme/tokens';

// The shared otpSendRequestSchema checks the full +91 number again before anything is sent.
const loginFormSchema = z.object({
  phone: z.string().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit mobile number'),
});
type LoginForm = z.infer<typeof loginFormSchema>;

/**
 * Sends a code, unless this number got one less than 60 seconds ago: then the code screen just opens again, with the
 * time that is left. Also when only the server knows about that code.
 */
async function requestCode(phone: string): Promise<{ devOtp?: string }> {
  const last = await getOtpRequest();
  if (last?.phone === phone && last.resendAt > Date.now()) return {};
  try {
    return await sendOtp(phone);
  } catch (err) {
    if (retryAfterSeconds(err) !== null) return {};
    throw err;
  }
}

export default function LoginScreen() {
  const router = useRouter();
  const {
    control,
    handleSubmit,
    getValues,
    setValue,
    formState: { errors },
  } = useForm<LoginForm>({ resolver: zodResolver(loginFormSchema), defaultValues: { phone: useLoginDraftStore.getState().digits } });

  // The app was closed while waiting for the code: fill in the number again.
  useEffect(() => {
    void getOtpRequest().then((last) => {
      if (last && !getValues('phone')) setValue('phone', cleanPhone(last.phone));
    });
  }, [getValues, setValue]);

  const send = useMutation({
    mutationFn: (digits: string) => requestCode(`+91${digits}`),
    onSuccess: (data, digits) => {
      router.push({
        pathname: '/otp',
        params: { phone: `+91${digits}`, ...(data.devOtp ? { devOtp: data.devOtp } : {}) },
      });
    },
  });

  const google = useMutation({
    mutationFn: loginWithGoogle,
    onSuccess: (loggedIn) => {
      if (loggedIn) router.replace('/home');
    },
  });

  const submit = handleSubmit(({ phone }) => {
    google.reset();
    send.mutate(phone);
  });

  return (
    <Screen
      header={<FlowHeader title="Step 1 of 3" onBack={() => router.dismissTo('/goals')} />}
      footer={
        <>
          <Button title="Send code" onPress={() => void submit()} loading={send.isPending} disabled={google.isPending} testID="send-code" />
          {isGoogleEnabled() ? (
            <>
              <View style={styles.orRow}>
                <View style={styles.orLine} />
                <Text style={text.small}>or</Text>
                <View style={styles.orLine} />
              </View>
              <GoogleButton
                onPress={() => {
                  send.reset();
                  google.mutate();
                }}
                loading={google.isPending}
                disabled={send.isPending}
                testID="google-login"
              />
              {google.isError ? (
                <Text style={text.error} accessibilityRole="alert" testID="google-error">
                  {waitProblem(google.error)?.message ?? (google.error instanceof Error ? google.error.message : 'Google sign-in did not work. Please try again.')}
                </Text>
              ) : null}
            </>
          ) : null}
          <View style={styles.lockRow}>
            <Lock size={16} color={colors.inkSoft} strokeWidth={2} />
            <Text style={text.small}>We never share your number.</Text>
          </View>
          <Text style={[text.small, styles.terms]}>
            By continuing, you agree to our <Text style={styles.bold}>Terms</Text> and{' '}
            <Text style={styles.bold}>Privacy policy</Text>.
          </Text>
        </>
      }
    >
      <View style={styles.heading}>
        <Text style={text.title} accessibilityRole="header">
          Save your plan
        </Text>
        <Text style={text.body}>We will send a 6-digit code to your phone. No password to remember.</Text>
      </View>

      <View style={styles.fieldBlock}>
        <Controller
          control={control}
          name="phone"
          render={({ field: { value, onChange, onBlur } }) => (
            <TextField
              label="Phone number"
              prefix="+91"
              value={formatPhone(value)}
              onChangeText={(input) => {
                send.reset();
                onChange(cleanPhone(input));
                useLoginDraftStore.getState().setDigits(cleanPhone(input));
              }}
              onBlur={onBlur}
              placeholder="98765 43210"
              keyboardType="phone-pad"
              inputMode="numeric"
              autoComplete="tel-national"
              textContentType="telephoneNumber"
              maxLength={14}
              returnKeyType="send"
              onSubmitEditing={() => void submit()}
              error={errors.phone?.message}
            />
          )}
        />
        {send.isError ? (
          <Text style={text.error} accessibilityRole="alert" testID="send-error">
            {send.error instanceof Error ? send.error.message : 'Could not send the code. Please try again.'}
          </Text>
        ) : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { gap: 6 },
  fieldBlock: { gap: spacing.xs },
  orRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  orLine: { flex: 1, height: 1, backgroundColor: colors.line },
  lockRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  terms: { textAlign: 'center' },
  bold: { fontFamily: fontFamily.bold, color: colors.ink },
});
