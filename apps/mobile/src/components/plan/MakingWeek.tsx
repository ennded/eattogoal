import { ActivityIndicator, View } from 'react-native';
import { colors } from '../../theme/tokens';
import { CenterMessage } from '../CenterMessage';

/** While the server makes a new plan. Mostly a few seconds, longer when other people are making one too. */
export function MakingWeek() {
  return (
    <View style={{ flexGrow: 1 }} accessibilityLiveRegion="polite" testID="making-week">
      <CenterMessage
        icon={<ActivityIndicator size="large" color={colors.primary} />}
        title="Making your week"
        message="Picking Indian meals you like, and fitting them to your targets and budget. This can take up to a minute."
      />
    </View>
  );
}
