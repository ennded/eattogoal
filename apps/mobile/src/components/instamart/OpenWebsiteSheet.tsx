import { Text } from 'react-native';
import { text } from '../../theme/tokens';
import { Button } from '../Button';
import { Sheet } from '../grocery/Sheet';

/** The Swiggy app is not installed: says what the website may ask for, before it opens. */
export function OpenWebsiteSheet({ onOpen, onClose }: { onOpen: () => void; onClose: () => void }) {
  return (
    <Sheet title="Open Swiggy's website?" onClose={onClose} testID="website-sheet">
      <Text style={text.body}>
        The Swiggy app is not on this phone. The website may ask you to log in with an OTP, even though Eat2Goal is connected. Use the same
        number to see your cart.
      </Text>
      <Button title="Open website" onPress={onOpen} testID="website-open" />
      <Button title="Not now" variant="secondary" onPress={onClose} testID="website-cancel" />
    </Sheet>
  );
}
