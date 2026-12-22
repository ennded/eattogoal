import { ShoppingBasket } from 'lucide-react-native';
import { CenterMessage } from '../../../src/components/CenterMessage';
import { Screen } from '../../../src/components/Screen';
import { TabTitle } from '../../../src/components/TabTitle';
import { colors } from '../../../src/theme/tokens';

/** Placeholder: the grocery list is the next feature. */
export default function GroceryScreen() {
  return (
    <Screen edges={['top', 'left', 'right']}>
      <TabTitle>Grocery</TabTitle>
      <CenterMessage
        icon={<ShoppingBasket size={40} color={colors.primary} strokeWidth={2} />}
        title="Your grocery list is coming soon"
        message="It will be made from the plan you approve."
      />
    </Screen>
  );
}
