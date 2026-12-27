import { View } from 'react-native';
import { Activity as ActivityIcon, Armchair, Dumbbell, Footprints } from 'lucide-react-native';
import type { Activity } from '@eat2goal/shared';
import { colors } from '../../theme/tokens';
import { ChoiceRow } from '../Choice';

export const LEVELS: Array<{ value: Activity['activityLevel']; label: string; description: string; Icon: typeof Armchair }> = [
  { value: 'sitting', label: 'Mostly sitting', description: 'Desk job, little walking', Icon: Armchair },
  { value: 'light', label: 'Lightly active', description: 'Daily walks, housework', Icon: Footprints },
  { value: 'active', label: 'Active', description: 'Gym or sport 3 to 5 days a week', Icon: Dumbbell },
  { value: 'very_active', label: 'Very active', description: 'Daily training or physical work', Icon: ActivityIcon },
];

/** How active the week is. The same rows in About you and in Profile. */
export function ActivityInput({ value, onChange }: { value: Activity['activityLevel'] | undefined; onChange: (level: Activity['activityLevel']) => void }) {
  return (
    <View style={{ gap: 8 }}>
      {LEVELS.map(({ value: level, label, description, Icon }) => {
        const selected = value === level;
        return (
          <ChoiceRow
            key={level}
            testID={`level-${level}`}
            label={label}
            description={description}
            icon={<Icon size={22} color={selected ? colors.primary : colors.inkSoft} strokeWidth={2} />}
            selected={selected}
            onPress={() => onChange(level)}
          />
        );
      })}
    </View>
  );
}
