import { useCallback, useEffect, useRef } from 'react';
import { BackHandler } from 'react-native';
import { useFocusEffect } from 'expo-router';

/**
 * Android's back button or gesture does the same as the screen's back arrow. The two headers call this, so the
 * arrow and the button can never do different things. Only the screen in front listens. Without `onBack`, Android
 * does its usual thing.
 */
export function useAndroidBack(onBack: (() => void) | undefined): void {
  const latest = useRef(onBack);
  useEffect(() => {
    latest.current = onBack;
  });
  const active = onBack !== undefined;
  useFocusEffect(
    useCallback(() => {
      if (!active) return undefined;
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        latest.current?.();
        return true;
      });
      return () => subscription.remove();
    }, [active]),
  );
}
