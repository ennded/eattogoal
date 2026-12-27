import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { saveFoodHabitsRequestSchema, type Allergen, type FoodChoice } from '@eat2goal/shared';
import { AvoidFoods } from '../../../src/components/profile/AvoidFoods';
import { EditScreen, Group, WithProfile } from '../../../src/components/profile/EditScreen';
import { AllergenInput, CookingStyleInput, DietInput } from '../../../src/components/profile/FoodInputs';
import { shouldRetry } from '../../../src/lib/planService';
import { fetchFoodNames, saveFoodHabits, type Profile } from '../../../src/lib/profileService';
import { useAuthStore } from '../../../src/stores/authStore';

const TITLE = 'Food and allergies';
const same = (a: readonly string[], b: readonly string[]) => [...a].sort().join() === [...b].sort().join();

function Form({ profile }: { profile: Profile }) {
  const userId = useAuthStore((s) => s.user?.id);
  const savedIds = profile.avoidFoodIds ?? [];
  const [dietType, setDiet] = useState(profile.dietType ?? undefined);
  const [foodStyle, setStyle] = useState(profile.foodStyle ?? undefined);
  const [allergens, setAllergens] = useState((profile.allergens ?? []) as Allergen[]);
  /** Null until the user changes the list. */
  const [avoid, setAvoid] = useState<FoodChoice[] | null>(null);
  // The profile has ids only. Without the names the list is not shown, and saving leaves it as it is.
  const names = useQuery({ queryKey: ['foodNames', userId, savedIds.join()], queryFn: () => fetchFoodNames(savedIds), retry: shouldRetry });
  const list = avoid ?? names.data;

  const parsed = saveFoodHabitsRequestSchema.safeParse({
    dietType,
    foodStyle,
    allergens,
    region: profile.region,
    dislikes: profile.dislikes ?? [],
    ...(avoid ? { avoidFoodIds: avoid.map((f) => f.id) } : {}),
  });
  const changed =
    dietType !== profile.dietType ||
    foodStyle !== profile.foodStyle ||
    !same(allergens, profile.allergens ?? []) ||
    (avoid !== null && !same(avoid.map((f) => f.id), savedIds));

  return (
    <EditScreen title={TITLE} changed={changed} affectsDishes checksDishes onSave={() => (parsed.success ? () => saveFoodHabits(parsed.data) : null)}>
      <Group title="What do you eat?">
        <DietInput value={dietType} onChange={setDiet} />
      </Group>
      <Group title="Allergies" hint="We never plan a dish with these.">
        <AllergenInput value={allergens} onChange={setAllergens} />
      </Group>
      <Group title="Foods to avoid" hint="Foods you do not like or do not want. For an allergy, use the list above.">
        <AvoidFoods list={list} failed={names.isError} onRetry={() => void names.refetch()} onChange={setAvoid} />
      </Group>
      <Group title="Cooking style">
        <CookingStyleInput value={foodStyle} onChange={setStyle} />
      </Group>
    </EditScreen>
  );
}

export default function EditFoodScreen() {
  return <WithProfile title={TITLE}>{(profile) => <Form profile={profile} />}</WithProfile>;
}
