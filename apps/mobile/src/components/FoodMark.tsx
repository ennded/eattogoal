import { View } from 'react-native';

/** The Indian food mark: a square outline with a dot. Green for veg, brown for non-veg. */
export function FoodMark({ color }: { color: string }) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: 14, height: 14, borderWidth: 1.5, borderColor: color, alignItems: 'center', justifyContent: 'center' }}
    >
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} />
    </View>
  );
}

export const VEG_GREEN = '#2E9E5B';
export const NONVEG_BROWN = '#8B3A1E';
