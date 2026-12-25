import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { AppState, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation } from '@tanstack/react-query';
import { Button } from '../../src/components/Button';
import { DevOtpBanner } from '../../src/components/DevOtpBanner';
import { FlowHeader } from '../../src/components/FlowHeader';
import { OTP_LENGTH, OtpBoxes } from '../../src/components/OtpBoxes';
import { Screen } from '../../src/components/Screen';
import { RESEND_SECONDS, retryAfterSeconds, sendOtp, verifyOtp } from '../../src/lib/authService';
import { formatE164 } from '../../src/lib/phone';
import { getOtpRequest } from '../../src/lib/secureStore';
import { colors, fontFamily, spacing, text } from '../../src/theme/tokens';

/**
 * Seconds until a new code may be asked for. It is worked out from the clock, not by counting ticks, so it stays right
 * while the app is in the background or closed. null: the saved time is still being read.
 */
function useResendCountdown(phone: string) {
  const [resendAt, setResendAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const restart = (at: number) => {
    setResendAt(at);
    setNow(Date.now());
  };

  useEffect(() => {
    let open = true;
    void getOtpRequest().then((last) => {
      if (open) restart(last?.phone === phone ? last.resendAt : 0);
    });
    return () => {
      open = false;
    };
  }, [phone]);

  // Never more than 60, even if the phone's clock was changed.
  const seconds = resendAt === null ? null : Math.min(RESEND_SECONDS, Math.max(0, Math.ceil((resendAt - now) / 1000)));
  const running = seconds !== null && seconds > 0;
  useEffect(() => {
    if (!running) return undefined;
    const update = () => setNow(Date.now());
    const timer = setInterval(update, 1000);
    const back = AppState.addEventListener('change', (state) => {
      if (state === 'active') update();
    });
    return () => {
      clearInterval(timer);
      back.remove();
    };
  }, [running]);

  return { seconds, restart };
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
  const { seconds, restart } = useResendCountdown(phone);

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
      restart(Date.now() + (data.resendInSeconds ?? RESEND_SECONDS) * 1000);
      inputRef.current?.focus();
    },
    onError: (err) => {
      setNotice(null);
      setError(messageOf(err));
      const wait = retryAfterSeconds(err);
      if (wait !== null) restart(Date.now() + wait * 1000);
    },
  });

  const complete = code.length === OTP_LENGTH;

  return (
    <Screen
      header={<FlowHeader title="Step 1 of 3" onBack={() => router.dismissTo('/login')} />}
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
          <Text style={styles.link} onPress={() => router.dismissTo('/login')} accessibilityRole="link">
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
        {seconds === null ? null : seconds > 0 ? (
          <Text style={[text.body, styles.center]} testID="resend-countdown">
            Didn't get it? Resend in <Text style={styles.countdown}>{`0:${String(seconds).padStart(2, '0')}`}</Text>
          </Text>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Resend"
            disabled={resend.isPending}
            onPress={() => resend.mutate()}
            style={styles.resendButton}
          >
            <Text style={styles.resendText}>{resend.isPending ? 'Sending…' : 'Resend'}</Text>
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
