import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CircleAlert, CircleCheck, Trash2, WifiOff } from 'lucide-react-native';
import { DELETED_DATA, DELETION_IS_PERMANENT, KEPT_DATA, type DeletionResult } from '@eat2goal/shared';
import { BackHeader } from '../../src/components/BackHeader';
import { BlockSkeleton } from '../../src/components/BlockSkeleton';
import { Button } from '../../src/components/Button';
import { CenterMessage } from '../../src/components/CenterMessage';
import { DevOtpBanner } from '../../src/components/DevOtpBanner';
import { GoogleButton } from '../../src/components/GoogleButton';
import { OTP_LENGTH, OtpBoxes } from '../../src/components/OtpBoxes';
import { InfoCard } from '../../src/components/plan/InfoCard';
import { useGoBack } from '../../src/components/profile/EditScreen';
import { Screen } from '../../src/components/Screen';
import {
  askGoogleToDelete,
  confirmDeletion,
  confirmGoogleDeletion,
  fetchDeletionInfo,
  leaveDeletedAccount,
  retryDeletion,
  sendDeletionCode,
} from '../../src/lib/accountService';
import { NetworkError, waitProblem } from '../../src/lib/api';
import { RESEND_SECONDS, retryAfterSeconds } from '../../src/lib/authService';
import { isGoogleEnabled } from '../../src/lib/googleSignIn';
import { formatE164 } from '../../src/lib/phone';
import { useAndroidBack } from '../../src/lib/useAndroidBack';
import { useCountdown } from '../../src/lib/useCountdown';
import { useAuthStore } from '../../src/stores/authStore';
import { colors, fontFamily, fontSize, radius, sizes, spacing, text } from '../../src/theme/tokens';

const ICON = { size: 40, color: colors.primary, strokeWidth: 2 } as const;
const messageOf = (err: unknown) => waitProblem(err)?.message ?? (err instanceof Error ? err.message : 'Something went wrong. Please try again.');

function ErrorText({ error }: { error: unknown }) {
  return error ? (
    <Text style={text.error} accessibilityRole="alert" testID="delete-error">
      {messageOf(error)}
    </Text>
  ) : null;
}

function DataList({ title, rows }: { title: string; rows: readonly string[] }) {
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>{title}</Text>
      {rows.map((row) => (
        <View key={row} style={styles.row}>
          <View style={styles.dot} />
          <Text style={styles.rowText}>{row}</Text>
        </View>
      ))}
    </View>
  );
}

/** Delete account: what is deleted, a code by SMS (or Google again), and the result. */
export default function DeleteAccountScreen() {
  const [codeSent, setCodeSent] = useState(false);
  const [devOtp, setDevOtp] = useState<string>();
  const [result, setResult] = useState<DeletionResult | null>(null);
  const { seconds, restart } = useCountdown(RESEND_SECONDS);

  const send = useMutation({
    mutationFn: sendDeletionCode,
    onSuccess: (sent) => {
      setDevOtp(sent.devOtp);
      setCodeSent(true);
      restart(Date.now() + (sent.resendInSeconds ?? RESEND_SECONDS) * 1000);
    },
    onError: (err) => {
      // A code went out less than a minute ago: it is still good.
      const wait = waitProblem(err) && retryAfterSeconds(err);
      if (!wait) return;
      setCodeSent(true);
      restart(Date.now() + wait * 1000);
    },
  });

  // For a Google login: the token of the new sign-in, until the last button is pressed.
  const [idToken, setIdToken] = useState<string | null>(null);
  const [googleError, setGoogleError] = useState<unknown>(null);
  const google = useMutation({ mutationFn: askGoogleToDelete, onMutate: () => setGoogleError(null), onSuccess: setIdToken, onError: setGoogleError });

  if (result) return <ResultStep result={result} onResult={setResult} />;
  if (codeSent) {
    return (
      <CodeStep
        devOtp={devOtp}
        seconds={seconds ?? 0}
        onResend={() => send.mutateAsync()}
        resending={send.isPending}
        onBack={() => {
          send.reset();
          setCodeSent(false);
        }}
        onResult={setResult}
      />
    );
  }
  if (idToken) {
    return (
      <GoogleStep
        idToken={idToken}
        onBack={() => setIdToken(null)}
        // Each Google sign-in counts for one try: start again, and say why.
        onError={(err) => {
          setGoogleError(err);
          setIdToken(null);
        }}
        onResult={setResult}
      />
    );
  }
  return (
    <InfoStep
      onSend={() => send.mutate()}
      onGoogle={() => google.mutate()}
      sending={send.isPending || google.isPending}
      error={send.error ?? googleError}
    />
  );
}

function InfoStep({ onSend, onGoogle, sending, error }: { onSend: () => void; onGoogle: () => void; sending: boolean; error: unknown }) {
  const goBack = useGoBack();
  const phone = useAuthStore((s) => s.user?.phone);
  const userId = useAuthStore((s) => s.user?.id);
  // Always asked again: an order may have started or finished since.
  const info = useQuery({ queryKey: ['deletion', userId], queryFn: fetchDeletionInfo, retry: false, gcTime: 0, staleTime: 0 });
  const header = <BackHeader title="Delete account" onBack={goBack} />;

  if (info.isPending) {
    return (
      <Screen header={header} gap={14}>
        <BlockSkeleton blocks={[96, 200]} label="Loading" testID="delete-loading" />
      </Screen>
    );
  }
  if (info.isError) {
    const offline = info.error instanceof NetworkError;
    return (
      <Screen header={header} footer={<Button title="Try again" onPress={() => void info.refetch()} loading={info.isFetching} testID="delete-reload" />}>
        <CenterMessage
          icon={offline ? <WifiOff {...ICON} /> : <CircleAlert {...ICON} />}
          title={offline ? "Can't reach Eat2Goal" : 'Something went wrong'}
          message={`${messageOf(info.error)} Nothing was deleted.`}
        />
      </Screen>
    );
  }

  const { method, waitMessage, note } = info.data;
  const available = info.data.available && (method === 'phone' || isGoogleEnabled());
  const footer = !available ? (
    <Button title="Back" variant="secondary" onPress={goBack} testID="delete-cancel" />
  ) : waitMessage ? (
    <>
      <Button title="Check again" onPress={() => void info.refetch()} loading={info.isFetching} testID="delete-check-order" />
      <Button title="Keep my account" variant="secondary" onPress={goBack} testID="delete-cancel" />
    </>
  ) : (
    <>
      <ErrorText error={error} />
      {method === 'google' ? (
        <>
          <Text style={[text.small, styles.center]}>Next, sign in again with the Google account you use for Eat2Goal. Nothing is deleted before the last step.</Text>
          <GoogleButton onPress={onGoogle} loading={sending} testID="delete-google" />
        </>
      ) : (
        <>
          <Text style={[text.small, styles.center]}>{`Next, we send a code to ${phone ? formatE164(phone) : 'your phone'}. Nothing is deleted before you type it.`}</Text>
          <Button title="Send code to delete" onPress={onSend} loading={sending} style={styles.danger} testID="delete-send" />
        </>
      )}
      <Button title="Keep my account" variant="secondary" onPress={goBack} disabled={sending} testID="delete-cancel" />
    </>
  );

  return (
    <Screen header={header} gap={14} paddingTop={spacing.md} footer={footer}>
      {!available ? (
        <InfoCard
          testID="delete-not-available"
          title="Not available right now"
          lines={[
            `${method === 'google' ? 'You log in with Google, and Google login is' : 'You log in with your phone number, and codes by SMS are'} off at the moment. Please try again later. Nothing was deleted.`,
          ]}
        />
      ) : null}
      {available && waitMessage ? <InfoCard testID="delete-wait" title="Your Swiggy order comes first" lines={[waitMessage]} /> : null}
      <View style={styles.permanent} testID="delete-permanent">
        <Trash2 size={22} color={colors.danger} strokeWidth={2} />
        <Text style={styles.permanentText}>{DELETION_IS_PERMANENT}</Text>
      </View>
      {available && note ? <InfoCard testID="delete-note" title="Check your last Swiggy order" lines={[note]} /> : null}
      <DataList title="What we delete" rows={DELETED_DATA} />
      <DataList title="What stays" rows={KEPT_DATA} />
    </Screen>
  );
}

function GoogleStep({ idToken, onBack, onError, onResult }: { idToken: string; onBack: () => void; onError: (err: unknown) => void; onResult: (result: DeletionResult) => void }) {
  const confirm = useMutation({ mutationFn: () => confirmGoogleDeletion(idToken), onSuccess: onResult, onError });
  return (
    <Screen
      // Not while it is being deleted: leaving now would hide the result.
      header={<BackHeader title="Delete account" onBack={() => (confirm.isPending ? undefined : onBack())} />}
      footer={
        <>
          <Button title="Delete my account for ever" onPress={() => confirm.mutate()} loading={confirm.isPending} style={styles.danger} testID="delete-confirm" />
          <Button title="Keep my account" variant="secondary" onPress={onBack} disabled={confirm.isPending} testID="delete-cancel" />
        </>
      }
    >
      <View style={{ gap: 6 }}>
        <Text style={text.title} accessibilityRole="header">
          Delete your account?
        </Text>
        <Text style={text.body}>{`You signed in with Google again. ${DELETION_IS_PERMANENT}`}</Text>
      </View>
    </Screen>
  );
}

interface CodeStepProps {
  devOtp: string | undefined;
  seconds: number;
  onResend: () => Promise<unknown>;
  resending: boolean;
  onBack: () => void;
  onResult: (result: DeletionResult) => void;
}

function CodeStep({ devOtp, seconds, onResend, resending, onBack, onResult }: CodeStepProps) {
  const phone = useAuthStore((s) => s.user?.phone);
  const [code, setCode] = useState('');
  const [error, setError] = useState<unknown>(null);
  const confirm = useMutation({ mutationFn: () => confirmDeletion(code), onSuccess: onResult, onError: setError });
  const change = (next: string) => {
    setError(null);
    setCode(next);
  };
  const resend = () => {
    change('');
    onResend().catch(setError);
  };

  return (
    <Screen
      // Not while it is being deleted: leaving now would hide the result.
      header={<BackHeader title="Delete account" onBack={() => (confirm.isPending ? undefined : onBack())} />}
      footer={
        <>
          <Button
            title="Delete my account for ever"
            onPress={() => {
              setError(null);
              confirm.mutate();
            }}
            disabled={code.length !== OTP_LENGTH}
            loading={confirm.isPending}
            style={styles.danger}
            testID="delete-confirm"
          />
          <Button title="Keep my account" variant="secondary" onPress={onBack} disabled={confirm.isPending} testID="delete-cancel" />
        </>
      }
    >
      <View style={{ gap: 6 }}>
        <Text style={text.title} accessibilityRole="header">
          Enter the code to delete
        </Text>
        <Text style={text.body}>{`Sent to ${phone ? formatE164(phone) : 'your phone'}. ${DELETION_IS_PERMANENT}`}</Text>
      </View>
      <View style={{ gap: spacing.xs }}>
        <OtpBoxes value={code} onChange={change} hasError={Boolean(error)} autoFocus editable={!confirm.isPending} />
        <ErrorText error={error} />
      </View>
      <DevOtpBanner devOtp={devOtp} onFill={change} />
      {seconds > 0 ? (
        <Text style={[text.body, styles.center]} testID="delete-countdown">{`Didn't get it? Resend in 0:${String(seconds).padStart(2, '0')}`}</Text>
      ) : (
        <Pressable accessibilityRole="button" accessibilityLabel="Resend" disabled={resending || confirm.isPending} onPress={resend} style={styles.resend} testID="delete-resend">
          <Text style={styles.resendText}>{resending ? 'Sending…' : 'Resend'}</Text>
        </Pressable>
      )}
    </Screen>
  );
}

function ResultStep({ result, onResult }: { result: DeletionResult; onResult: (result: DeletionResult) => void }) {
  // There is no account to go back to.
  useAndroidBack(leaveDeletedAccount);
  const retry = useMutation({ mutationFn: retryDeletion, onSuccess: onResult });

  if (result.status === 'deleted') {
    return (
      <Screen footer={<Button title="Done" onPress={leaveDeletedAccount} testID="delete-done" />}>
        <CenterMessage icon={<CircleCheck {...ICON} />} title="Your account is deleted" message="Your data is gone and you are logged out on every device. Thank you for trying Eat2Goal." />
        {result.note ? <InfoCard testID="delete-note" title="Check your last Swiggy order" lines={[result.note]} /> : null}
      </Screen>
    );
  }
  return (
    <Screen
      footer={
        <>
          <ErrorText error={retry.error} />
          <Button title="Try again" onPress={() => retry.mutate(result.retryToken)} loading={retry.isPending} testID="delete-retry" />
          <Button title="Close" variant="secondary" onPress={leaveDeletedAccount} disabled={retry.isPending} testID="delete-close" />
        </>
      }
    >
      <CenterMessage
        icon={<CircleAlert {...ICON} />}
        title="Not finished yet"
        message="Your account is closed, but some data is still being deleted. Try again now, or close the app: we go on by ourselves. You don't need to confirm again."
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, borderRadius: radius.card, padding: spacing.md, gap: 10 },
  cardTitle: { fontFamily: fontFamily.bold, fontSize: fontSize.body, color: colors.ink },
  row: { flexDirection: 'row', gap: 12 },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 7, backgroundColor: colors.primary },
  rowText: { flex: 1, fontFamily: fontFamily.regular, fontSize: 14, lineHeight: 21, color: colors.ink },
  permanent: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.dangerTint, borderRadius: radius.card, padding: 14 },
  permanentText: { flex: 1, fontFamily: fontFamily.bold, fontSize: fontSize.body, lineHeight: 22, color: colors.ink },
  danger: { backgroundColor: colors.danger },
  center: { textAlign: 'center' },
  resend: { minHeight: sizes.touch, alignItems: 'center', justifyContent: 'center' },
  resendText: { fontFamily: fontFamily.bold, fontSize: fontSize.body, color: colors.primary },
});
