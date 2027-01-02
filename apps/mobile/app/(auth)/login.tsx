import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Controller, useForm } from 'react-hook-form';
import { PHONE_NUMBER_NOTE } from '@eat2goal/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { CircleAlert, Lock, WifiOff } from 'lucide-react-native';
import { z } from 'zod';
import { BlockSkeleton } from '../../src/components/BlockSkeleton';
import { Button } from '../../src/components/Button';
import { CenterMessage } from '../../src/components/CenterMessage';
import { FlowHeader } from '../../src/components/FlowHeader';
import { GoogleButton } from '../../src/components/GoogleButton';
import { LegalLink, useLegalPages } from '../../src/components/LegalLink';
import { Screen } from '../../src/components/Screen';
import { TextField } from '../../src/components/TextField';
import { NetworkError, waitProblem } from '../../src/lib/api';
import { loginWithGoogle, retryAfterSeconds, sendOtp } from '../../src/lib/authService';
import { GoogleSignInError, isGoogleEnabled } from '../../src/lib/googleSignIn';
import { useLoginMethods } from '../../src/lib/loginMethods';
import { getOtpRequest } from '../../src/lib/secureStore';
import { useLoginDraftStore } from '../../src/stores/loginDraftStore';
import { cleanPhone, formatPhone } from '../../src/lib/phone';
import { colors, spacing, text } from '../../src/theme/tokens';

// The shared otpSendRequestSchema checks the full +91 number again before anything is sent.
const loginFormSchema = z.object({
  phone: z.string().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit mobile number'),
});
type LoginValues = z.infer<typeof loginFormSchema>;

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

const ICON = { size: 40, color: colors.primary, strokeWidth: 2 } as const;

/** Shows only the login methods that the server has on and that this build can use. */
export default function LoginScreen() {
  const router = useRouter();
  const methods = useLoginMethods();
  const phone = methods.data?.phone === true;
  const google = methods.data?.google === true && isGoogleEnabled();
  if (phone || google) return <LoginForm phone={phone} google={google} />;

  const header = <FlowHeader title="Step 1 of 3" onBack={() => router.dismissTo('/goals')} />;
  if (methods.isPending) {
    return (
      <Screen header={header}>
        <BlockSkeleton blocks={[64, 56]} label="Loading" testID="login-loading" />
      </Screen>
    );
  }
  const offline = methods.error instanceof NetworkError;
  return (
    <Screen header={header} footer={<Button title="Try again" onPress={() => void methods.refetch()} loading={methods.isFetching} testID="login-reload" />}>
      <CenterMessage
        icon={offline ? <WifiOff {...ICON} /> : <CircleAlert {...ICON} />}
        title={offline ? "Can't reach Eat2Goal" : methods.isError ? 'Something went wrong' : 'Login is not available right now'}
        message={offline ? 'Check your internet connection and try again.' : 'Please try again in a moment.'}
      />
    </Screen>
  );
}

function googleProblem(err: unknown, phone: boolean): string {
  const message = waitProblem(err)?.message ?? (err instanceof Error ? err.message : 'Google sign-in did not work. Please try again.');
  return phone && err instanceof GoogleSignInError ? `${message} You can also use your phone number.` : message;
}

function LoginForm({ phone: withPhone, google: withGoogle }: { phone: boolean; google: boolean }) {
  const router = useRouter();
  const legal = useLegalPages();
  const {
    control,
    handleSubmit,
    getValues,
    setValue,
    formState: { errors },
  } = useForm<LoginValues>({ resolver: zodResolver(loginFormSchema), defaultValues: { phone: useLoginDraftStore.getState().digits } });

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
          {withPhone ? (
            <Button title="Send code" onPress={() => void submit()} loading={send.isPending} disabled={google.isPending} testID="send-code" />
          ) : null}
          {withPhone && withGoogle ? (
            <View style={styles.orRow}>
              <View style={styles.orLine} />
              <Text style={text.small}>or</Text>
              <View style={styles.orLine} />
            </View>
          ) : null}
          {withGoogle ? (
            <>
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
                  {googleProblem(google.error, withPhone)}
                </Text>
              ) : null}
            </>
          ) : null}
          {withPhone ? (
            <View style={styles.lockRow}>
              <Lock size={16} color={colors.inkSoft} strokeWidth={2} />
              <Text style={text.small}>{PHONE_NUMBER_NOTE}</Text>
            </View>
          ) : null}
          <Text style={[text.small, styles.terms]}>
            By continuing, you agree to our <LegalLink page="terms" onOpen={legal.open} /> and{' '}
            <LegalLink page="privacy" onOpen={legal.open} />.
          </Text>
          {legal.problem}
        </>
      }
    >
      <View style={styles.heading}>
        <Text style={text.title} accessibilityRole="header">
          Save your plan
        </Text>
        <Text style={text.body}>
          {withPhone ? 'We will send a 6-digit code to your phone. No password to remember.' : 'Sign in with your Google account. No new password to remember.'}
        </Text>
      </View>

      {withPhone ? (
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
      ) : null}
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
});
