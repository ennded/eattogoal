import { StyleSheet, Text, View } from 'react-native';
import { CircleAlert, CircleCheck } from 'lucide-react-native';
import { leaveOutText, type Allergen, type LeaveOutId, type UserDietType } from '@eat2goal/shared';
import { allergenText, dietAlertText } from '../../lib/foodChoices';
import { colors, fontFamily, fontSize } from '../../theme/tokens';

interface AllergyNoteProps {
  leaveOut?: readonly LeaveOutId[];
  allergyAlert?: readonly Allergen[];
  dietAlert?: UserDietType;
  /** The button this dish or side has of its own. */
  action?: 'swap' | 'remove';
  testID?: string;
}

const ACTION = { swap: 'Swap it.', remove: 'Remove it.' };

/**
 * What this user has to know about a dish: "Make this without hing", not safe for an allergy, or not right for the diet.
 * One line at most: an allergy matters more than the diet, and there is no point in changing a dish that has to go.
 */
export function AllergyNote({ leaveOut = [], allergyAlert = [], dietAlert, action, testID }: AllergyNoteProps) {
  if (allergyAlert.length > 0) {
    return (
      <View style={styles.row} testID={testID}>
        <CircleAlert size={18} color={colors.danger} strokeWidth={2} />
        <Text style={[styles.text, { color: colors.danger }]}>
          {`Not safe for your allergy (${allergenText(allergyAlert).toLowerCase()}). Please do not eat this. ${action ? ACTION[action] : 'Build a new plan.'}`}
        </Text>
      </View>
    );
  }
  if (dietAlert) {
    return (
      <View style={styles.row} testID={testID}>
        <CircleAlert size={18} color={colors.danger} strokeWidth={2} />
        <Text style={[styles.text, { color: colors.danger }]}>{`${dietAlertText(dietAlert)}. ${action ? ACTION[action] : 'Swap it or make a new plan.'}`}</Text>
      </View>
    );
  }
  if (leaveOut.length === 0) return null;
  return (
    <View style={styles.row} testID={testID}>
      <CircleCheck size={18} color={colors.accentText} strokeWidth={2} />
      <Text style={[styles.text, { color: colors.accentText }]}>{leaveOutText(leaveOut)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  text: { flex: 1, fontFamily: fontFamily.bold, fontSize: fontSize.small },
});
