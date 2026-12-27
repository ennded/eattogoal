import { useState } from 'react';
import { Text } from 'react-native';
import { EditScreen, WithProfile } from '../../../src/components/profile/EditScreen';
import { GoalPicker } from '../../../src/components/profile/GoalPicker';
import { toSelection, toggleGoal, type GoalPicks } from '../../../src/lib/goalRules';
import { saveGoalChange, type Profile } from '../../../src/lib/profileService';
import { text } from '../../../src/theme/tokens';

const TITLE = 'Goal';
const key = (picks: GoalPicks) => [picks.mainGoal, ...[...picks.addOns].sort()].join();

function Form({ profile }: { profile: Profile }) {
  const [picks, setPicks] = useState<GoalPicks>({ mainGoal: profile.mainGoal, addOns: profile.addOns });
  const [error, setError] = useState<string | null>(null);

  return (
    <EditScreen
      title={TITLE}
      changed={key(picks) !== key(profile)}
      affectsDishes
      onSave={() => {
        const selection = toSelection(picks);
        setError(selection ? null : 'Pick one main goal: Lose weight, Gain weight, Build muscle or Eat healthy');
        return selection ? () => saveGoalChange(selection) : null;
      }}
    >
      <Text style={text.body}>Pick up to 3. Your main goal is marked.</Text>
      <GoalPicker
        picks={picks}
        onToggle={(id) => {
          const next = toggleGoal(picks, id);
          setError(next.error ?? null);
          setPicks(next.picks);
        }}
      />
      {error ? (
        <Text style={text.error} accessibilityRole="alert" testID="goals-error">
          {error}
        </Text>
      ) : null}
    </EditScreen>
  );
}

export default function EditGoalScreen() {
  return <WithProfile title={TITLE}>{(profile) => <Form profile={profile} />}</WithProfile>;
}
