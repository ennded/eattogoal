import { useState } from 'react';
import { MAX_NAME_LENGTH, saveBodyRequestSchema } from '@eat2goal/shared';
import { AgePicker } from '../../../src/components/AgePicker';
import { PrivacyNote } from '../../../src/components/PrivacyNote';
import { TextField } from '../../../src/components/TextField';
import { WEIGHT_ERROR, WeightField } from '../../../src/components/WeightField';
import { HeightInput, SexInput } from '../../../src/components/profile/BodyInputs';
import { EditScreen, Group, WithProfile } from '../../../src/components/profile/EditScreen';
import { saveBody, type Profile } from '../../../src/lib/profileService';
import { formatKg, parseKg } from '../../../src/lib/weight';

const TITLE = 'About me';

function Form({ profile }: { profile: Profile }) {
  const [name, setName] = useState(profile.name ?? '');
  const [sex, setSex] = useState(profile.sex ?? undefined);
  const [age, setAge] = useState(profile.age ?? undefined);
  const [heightCm, setHeightCm] = useState(profile.heightCm ?? undefined);
  const [weight, setWeight] = useState(profile.weightKg != null ? formatKg(profile.weightKg) : '');
  const [tried, setTried] = useState(false);
  const parsed = saveBodyRequestSchema.safeParse({ name, sex, age, heightCm, weightKg: parseKg(weight) });
  const wrong = (field: string) => tried && !parsed.success && parsed.error.issues.some((issue) => issue.path[0] === field);
  const changed =
    name.trim() !== (profile.name ?? '') ||
    sex !== profile.sex ||
    age !== profile.age ||
    heightCm !== profile.heightCm ||
    weight !== (profile.weightKg != null ? formatKg(profile.weightKg) : '');

  return (
    <EditScreen
      title={TITLE}
      changed={changed}
      onSave={() => {
        setTried(true);
        return parsed.success ? () => saveBody(parsed.data) : null;
      }}
    >
      <TextField label="Name (optional)" value={name} onChangeText={setName} maxLength={MAX_NAME_LENGTH} autoCapitalize="words" autoComplete="name-given" testID="name-input" />
      <Group title="Gender" hint="If you change this, we ask the health questions again." error={wrong('sex') && 'Choose an option'}>
        <SexInput value={sex} onChange={setSex} />
      </Group>
      <Group title="Age" error={wrong('age') && 'Eat2Goal is for people from 18 years'}>
        <AgePicker value={age} onChange={setAge} />
      </Group>
      <HeightInput value={heightCm} onChange={setHeightCm} />
      <WeightField value={weight} onChange={setWeight} error={wrong('weightKg') ? WEIGHT_ERROR : undefined} />
      <PrivacyNote />
    </EditScreen>
  );
}

export default function EditAboutScreen() {
  return <WithProfile title={TITLE}>{(profile) => <Form profile={profile} />}</WithProfile>;
}
