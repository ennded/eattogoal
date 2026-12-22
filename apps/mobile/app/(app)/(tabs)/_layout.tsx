import type { ComponentProps } from 'react';
import { Tabs } from 'expo-router';
import { CalendarDays, ShoppingBasket, User } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PressableScale } from '../../../src/components/PressableScale';
import { colors, fontFamily, fontSize, sizes, spacing } from '../../../src/theme/tokens';

type TabOptions = Exclude<NonNullable<ComponentProps<typeof Tabs>['screenOptions']>, (...args: never[]) => unknown>;
type TabButtonProps = Parameters<NonNullable<TabOptions['tabBarButton']>>[0];

function TabButton({ children, style, onPress, testID, ...rest }: TabButtonProps) {
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="tab"
      accessibilityLabel={rest['aria-label']}
      accessibilityState={{ selected: rest['aria-selected'] === true }}
      onPress={onPress}
      style={[style, { minHeight: sizes.touchLarge }]}
    >
      {children}
    </PressableScale>
  );
}

function tab(title: string, Icon: typeof User): TabOptions {
  return {
    title,
    tabBarButtonTestID: `tab-${title.toLowerCase()}`,
    tabBarAccessibilityLabel: title,
    tabBarIcon: ({ color }) => <Icon size={24} color={color as string} strokeWidth={2} />,
  };
}

/** Bottom tabs of a signed-in user who finished About you. */
export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        animation: 'fade',
        sceneStyle: { backgroundColor: colors.page },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.inkSoft,
        tabBarLabelStyle: { fontFamily: fontFamily.bold, fontSize: fontSize.caption },
        tabBarStyle: {
          height: sizes.tabBar + insets.bottom,
          paddingTop: spacing.xxs,
          paddingBottom: insets.bottom + spacing.xxs,
          backgroundColor: colors.card,
          borderTopColor: colors.line,
        },
        tabBarButton: (props) => <TabButton {...props} />,
      }}
    >
      <Tabs.Screen name="plan" options={tab('Plan', CalendarDays)} />
      <Tabs.Screen name="grocery" options={tab('Grocery', ShoppingBasket)} />
      <Tabs.Screen name="profile" options={tab('Profile', User)} />
    </Tabs>
  );
}
