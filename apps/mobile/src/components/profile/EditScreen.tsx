import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { CircleAlert, WifiOff } from 'lucide-react-native';
import { NetworkError } from '../../lib/api';
import { shouldRetry } from '../../lib/planService';
import { fetchProfile, type Profile } from '../../lib/profileService';
import { notSavedText, useSaveProfile, type SavedChange } from '../../lib/saveProfile';
import { useAuthStore } from '../../stores/authStore';
import { colors, fontFamily, spacing, text } from '../../theme/tokens';
import { BackHeader } from '../BackHeader';
import { BlockSkeleton } from '../BlockSkeleton';
import { Button } from '../Button';
import { CenterMessage } from '../CenterMessage';
import { Screen } from '../Screen';
import { SavedSheet, needsSheet } from './SavedSheet';

const ICON = { size: 40, color: colors.primary, strokeWidth: 2 } as const;

export function useGoBack(): () => void {
  const router = useRouter();
  return () => (router.canGoBack() ? router.back() : router.replace('/profile'));
}

/**
 * Loads the saved answers for an edit screen. Always from the server first: with an old copy, saving one answer could put
 * back an old allergy list. The form starts once, so a later load never changes what the user typed.
 */
export function WithProfile({ title, children }: { title: string; children: (profile: Profile) => ReactNode }) {
  const goBack = useGoBack();
  const userId = useAuthStore((s) => s.user?.id);
  const profile = useQuery({ queryKey: ['profile', userId], queryFn: fetchProfile, retry: shouldRetry });
  const [ready, setReady] = useState(false);
  if (!ready && profile.isFetchedAfterMount && profile.isSuccess && profile.data) setReady(true);
  if (ready && profile.data) return <>{children(profile.data)}</>;

  const header = <BackHeader title={title} onBack={goBack} />;
  if (profile.isFetching) {
    return (
      <Screen header={header} gap={14}>
        <BlockSkeleton blocks={[96, 96, 96]} label="Loading your answers" testID="edit-loading" />
      </Screen>
    );
  }
  const offline = profile.error instanceof NetworkError;
  return (
    <Screen header={header} footer={<Button title="Try again" onPress={() => void profile.refetch()} testID="edit-retry" />}>
      <CenterMessage
        icon={offline ? <WifiOff {...ICON} /> : <CircleAlert {...ICON} />}
        title={offline ? "Can't reach Eat2Goal" : "We couldn't load your answers"}
        message={offline ? profile.error!.message : 'Something went wrong. Please try again.'}
      />
    </Screen>
  );
}

interface EditScreenProps {
  title: string;
  /** Sends the answers. Null: something is missing, and the form shows what. */
  onSave: () => (() => Promise<Profile>) | null;
  /** The user changed something. */
  changed: boolean;
  /** The planner uses this answer itself, so a new plan is offered for any change. */
  affectsDishes?: boolean;
  /** Allergies or diet: warn about dishes that are not right any more. */
  checksDishes?: boolean;
  children: ReactNode;
}

/** One group of answers in Profile: the form, Save, and what the change means for the plan. */
export function EditScreen({ title, onSave, changed, affectsDishes, checksDishes = false, children }: EditScreenProps) {
  const router = useRouter();
  const goBack = useGoBack();
  const [saved, setSaved] = useState<SavedChange | null>(null);
  const { save, checkPlan, checking } = useSaveProfile<Profile>({ affectsDishes }, (next) => {
    // A new gender has other health questions. They come before anything else.
    if (next.profile.healthEligible == null) router.replace('/edit/health');
    else if (needsSheet(next, checksDishes)) setSaved(next);
    else goBack();
  });

  return (
    <>
      <Screen
        header={<BackHeader title={title} onBack={goBack} />}
        gap={20}
        paddingTop={spacing.md}
        footer={
          <>
            {save.isError ? (
              <Text style={text.error} accessibilityRole="alert" testID="save-error">
                {notSavedText(save.error)}
              </Text>
            ) : null}
            <Button
              title={save.isError ? 'Try again' : 'Save'}
              onPress={() => {
                const send = onSave();
                if (send) save.mutate(send);
              }}
              loading={save.isPending}
              disabled={!changed}
              testID="edit-save"
            />
          </>
        }
      >
        {children}
      </Screen>
      {saved ? (
        <SavedSheet
          saved={saved}
          checksDishes={checksDishes}
          onCheckPlan={() => void checkPlan(saved)}
          checking={checking}
          onSwitched={(profile) => save.mutate(async () => ({ ...profile, calorieChange: joined(saved, profile) }))}
          onClose={goBack}
        />
      ) : null}
    </>
  );
}

/** Two saves in a row show one change: from the calories before the first to the ones after the last. */
export const joined = (saved: SavedChange, next: Profile) =>
  next.calorieChange && saved.calories ? { before: saved.calories.before, after: next.calorieChange.after } : next.calorieChange;

/** A title with its input under it. */
export function Group({ title, hint, error, children }: { title: string; hint?: string; error?: string | false; children: ReactNode }) {
  return (
    <View style={styles.group}>
      <Text style={styles.title}>{title}</Text>
      {hint ? <Text style={text.small}>{hint}</Text> : null}
      {children}
      {error ? (
        <Text style={text.error} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 10 },
  title: { fontFamily: fontFamily.bold, fontSize: 15, color: colors.ink },
});
