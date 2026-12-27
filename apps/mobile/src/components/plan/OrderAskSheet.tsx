import { Text } from 'react-native';
import type { usePlanChanges } from '../../lib/usePlanChanges';
import { text } from '../../theme/tokens';
import { Button } from '../Button';
import { Sheet } from '../grocery/Sheet';

const ORDERED = {
  placed: 'You already ordered groceries for this plan.',
  open: 'You may have a grocery order for this plan.',
};

/** Groceries were ordered already, so a change of the plan asks first. Mounted only while open. */
export function OrderAskSheet({ order, confirm, cancel }: NonNullable<ReturnType<typeof usePlanChanges>['orderAsk']>) {
  return (
    <Sheet title="Change this meal?" onClose={cancel} testID="order-ask">
      <Text style={text.body}>{`${ORDERED[order]} Another dish may need different items. The order does not change, and we tell you what else to buy.`}</Text>
      <Button title="Change anyway" onPress={confirm} testID="order-ask-confirm" />
      <Button title="Keep my meals" variant="secondary" onPress={cancel} testID="order-ask-cancel" />
    </Sheet>
  );
}
