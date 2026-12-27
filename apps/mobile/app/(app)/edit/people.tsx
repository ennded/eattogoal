import { useState } from 'react';
import { budgetSchema } from '@eat2goal/shared';
import { EditScreen, Group, WithProfile } from '../../../src/components/profile/EditScreen';
import { BudgetInput, PeopleInput, TreatsInput } from '../../../src/components/profile/PeopleBudgetInputs';
import { clampBudget, defaultBudget } from '../../../src/lib/budgetRules';
import { saveBudget, type Profile } from '../../../src/lib/profileService';

const TITLE = 'People and budget';

function Form({ profile }: { profile: Profile }) {
  const [people, setPeople] = useState(profile.householdSize ?? 1);
  const [budget, setBudget] = useState(profile.weeklyBudgetInr ?? defaultBudget(people));
  const [treats, setTreats] = useState(profile.treatMealsPerWeek ?? 1);
  const parsed = budgetSchema.safeParse({ weeklyBudgetInr: budget, householdSize: people, treatMealsPerWeek: treats });

  return (
    <EditScreen
      title={TITLE}
      changed={people !== profile.householdSize || budget !== profile.weeklyBudgetInr || treats !== profile.treatMealsPerWeek}
      affectsDishes
      onSave={() => (parsed.success ? () => saveBudget(parsed.data) : null)}
    >
      <PeopleInput
        value={people}
        onChange={(next) => {
          setPeople(next);
          // Never below the lowest budget for this many people. Back to the saved number: the saved budget again.
          setBudget(next === profile.householdSize && profile.weeklyBudgetInr != null ? Math.max(budget, profile.weeklyBudgetInr) : clampBudget(budget, next));
        }}
      />
      <BudgetInput value={budget} people={people} onChange={setBudget} />
      <Group title="Treat meals per week" hint="Meals outside your plan, like eating out or ordering in.">
        <TreatsInput value={treats} onChange={setTreats} />
      </Group>
    </EditScreen>
  );
}

export default function EditPeopleScreen() {
  return <WithProfile title={TITLE}>{(profile) => <Form profile={profile} />}</WithProfile>;
}
