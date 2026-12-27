import { StyleSheet, Text, View } from 'react-native';
import { CircleAlert, CircleCheck } from 'lucide-react-native';
import { leaveOutText, type Allergen, type LeaveOutId } from '@eat2goal/shared';
import { allergenText } from '../../lib/foodChoices';
import { colors, fontFamily, fontSize } from '../../theme/tokens';

interface AllergyNoteProps {
  leaveOut?: readonly LeaveOutId[];
  allergyAlert?: readonly Allergen[];
  testID?: string;
}

/** What someone with an allergy must do for this dish: "Make this without hing", or not eat it at all. */
export function AllergyNote({ leaveOut = [], allergyAlert = [], testID }: AllergyNoteProps) {
  if (allergyAlert.length > 0) {
    return (
      <View style={styles.row} testID={testID}>
        <CircleAlert size={18} color={colors.danger} strokeWidth={2} />
        <Text style={[styles.text, { color: colors.danger }]}>
          {`Not safe for your allergy (${allergenText(allergyAlert).toLowerCase()}). Please do not eat this. Build a new plan.`}
        </Text>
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
