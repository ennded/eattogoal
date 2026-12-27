import { useState } from 'react';
import { activitySchema } from '@eat2goal/shared';
import { DayChips } from '../../../src/components/DayChips';
import { ActivityInput } from '../../../src/components/profile/ActivityInput';
import { EditScreen, Group, WithProfile } from '../../../src/components/profile/EditScreen';
import { saveActivity, type Profile } from '../../../src/lib/profileService';

const TITLE = 'Activity';

function Form({ profile }: { profile: Profile }) {
  const [activityLevel, setLevel] = useState(profile.activityLevel ?? undefined);
  const [workoutDaysPerWeek, setDays] = useState(profile.workoutDaysPerWeek ?? undefined);
  const [tried, setTried] = useState(false);
  const parsed = activitySchema.safeParse({ activityLevel, workoutDaysPerWeek });

  return (
    <EditScreen
      title={TITLE}
      changed={activityLevel !== profile.activityLevel || workoutDaysPerWeek !== profile.workoutDaysPerWeek}
      onSave={() => {
        setTried(true);
        return parsed.success ? () => saveActivity(parsed.data) : null;
      }}
    >
      <Group title="How active is your week?" error={tried && !activityLevel && 'Pick how active you are'}>
        <ActivityInput value={activityLevel} onChange={setLevel} />
      </Group>
      <Group title="Workout days a week" error={tried && workoutDaysPerWeek === undefined && 'Pick your workout days'}>
        <DayChips value={workoutDaysPerWeek} onChange={setDays} />
      </Group>
    </EditScreen>
  );
}

export default function EditActivityScreen() {
  return <WithProfile title={TITLE}>{(profile) => <Form profile={profile} />}</WithProfile>;
}
