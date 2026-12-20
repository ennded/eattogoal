import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation } from '@tanstack/react-query';
import { Button } from '../../src/components/Button';
import { DevOtpBanner } from '../../src/components/DevOtpBanner';
import { FlowHeader } from '../../src/components/FlowHeader';
import { OTP_LENGTH, OtpBoxes } from '../../src/components/OtpBoxes';
import { Screen } from '../../src/components/Screen';
import { sendOtp, verifyOtp } from '../../src/lib/authService';
import { formatE164 } from '../../src/lib/phone';
import { colors, fontFamily, spacing, text } from '../../src/theme/tokens';

// The API allows a new code only after 60 seconds, so the countdown matches it.
export const RESEND_SECONDS = 60;

function formatCountdown(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}

export default function OtpScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ phone?: string; devOtp?: string }>();
  const phone = params.phone ?? '';
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);

  const [code, setCode] = useState('');
  const [devOtp, setDevOtp] = useState<string | undefined>(params.devOtp);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(RESEND_SECONDS);

  useEffect(() => {
    if (seconds <= 0) return;
    const timer = setTimeout(() => setSeconds((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);

  const verify = useMutation({
    mutationFn: () => verifyOtp(phone, code),
    onSuccess: () => router.replace('/home'),
    onError: (err) => setError(messageOf(err)),
  });

  const resend = useMutation({
    mutationFn: () => sendOtp(phone),
    onSuccess: (data) => {
      setCode('');
      setError(null);
      setNotice('A new code was sent.');
      setDevOtp(data.devOtp);
      setSeconds(RESEND_SECONDS);
      inputRef.current?.focus();
    },
    onError: (err) => {
      setNotice(null);
      setError(messageOf(err));
    },
  });

  const complete = code.length === OTP_LENGTH;

  return (
    <Screen
      header={<FlowHeader title="Step 1 of 3" onBack={() => router.back()} />}
      footer={
        <Button
          title="Verify and continue"
          onPress={() => {
            setError(null);
            verify.mutate();
          }}
          disabled={!complete}
          loading={verify.isPending}
          testID="verify"
        />
      }
    >
      <View style={styles.heading}>
        <Text style={text.title} accessibilityRole="header">
          Enter the code
        </Text>
        <Text style={text.body}>
          Sent to {formatE164(phone)}.{' '}
          <Text style={styles.link} onPress={() => router.back()} accessibilityRole="link">
            Change
          </Text>
        </Text>
      </View>

      <View style={styles.block}>
        <OtpBoxes
          ref={inputRef}
          value={code}
          onChange={(next) => {
            setError(null);
            setNotice(null);
            setCode(next);
          }}
          hasError={error !== null}
          autoFocus
          editable={!verify.isPending}
        />
        {error ? (
          <Text style={text.error} accessibilityRole="alert" testID="otp-error">
            {error}
          </Text>
        ) : null}
        {notice && !error ? (
          <Text style={styles.notice} testID="otp-notice">
            {notice}
          </Text>
        ) : null}
      </View>

      <DevOtpBanner
        devOtp={devOtp}
        onFill={(value) => {
          setError(null);
          setCode(value);
        }}
      />

      <View style={styles.resendRow}>
        {seconds > 0 ? (
          <Text style={[text.body, styles.center]}>
            Didn't get it? Resend code in <Text style={styles.countdown}>{formatCountdown(seconds)}</Text>
          </Text>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Resend code"
            disabled={resend.isPending}
            onPress={() => resend.mutate()}
            style={styles.resendButton}
          >
            <Text style={styles.resendText}>{resend.isPending ? 'Sending…' : 'Resend code'}</Text>
          </Pressable>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { gap: 6 },
  block: { gap: spacing.xs },
  link: { fontFamily: fontFamily.bold, color: colors.ink },
  notice: { ...text.small, color: colors.primary },
  center: { textAlign: 'center' },
  countdown: { fontFamily: fontFamily.bold, color: colors.ink },
  resendRow: { alignItems: 'center' },
  resendButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.md },
  resendText: { fontFamily: fontFamily.bold, fontSize: 15, color: colors.primary },
});
