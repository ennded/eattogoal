import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MapPin } from 'lucide-react-native';
import { REGIONS } from '../lib/foodChoices';
import { shouldRetry } from '../lib/planService';
import { fetchProfile, saveRegion } from '../lib/profileService';
import { useAuthStore } from '../stores/authStore';
import { colors, fontFamily, fontSize, radius, spacing, text } from '../theme/tokens';
import { Chip } from './Chip';

/** Profile: the region whose dishes the planner prefers. Saved on tap. Hidden when the profile did not load. `afterSave` is shown under "Saved". */
export function RegionCard({ afterSave }: { afterSave?: ReactNode }) {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.user?.id);
  const profile = useQuery({ queryKey: ['profile', userId], queryFn: fetchProfile, retry: shouldRetry });
  const save = useMutation({
    mutationFn: saveRegion,
    onSuccess: (saved) => queryClient.setQueryData(['profile', userId], saved),
  });
  if (!profile.data) return null;
  const current = save.isPending ? save.variables : profile.data.region;

  return (
    <View style={styles.card} testID="region-card">
      <View style={styles.top}>
        <MapPin size={22} color={colors.primary} strokeWidth={2} />
        <View style={styles.text}>
          <Text style={styles.title}>Food from your region</Text>
          <Text style={text.small}>We pick these dishes first, as long as your targets are met.</Text>
        </View>
      </View>
      <View style={styles.chips}>
        {REGIONS.map((r) => (
          <Chip
            key={r.value}
            testID={`region-${r.value}`}
            label={r.label}
            selected={current === r.value}
            onPress={() => {
              if (current !== r.value && !save.isPending) save.mutate(r.value);
            }}
          />
        ))}
      </View>
      {save.isSuccess ? (
        <Text style={text.small} accessibilityLiveRegion="polite" testID="region-saved">
          Saved. Your next plan will use it.
        </Text>
      ) : null}
      {save.isSuccess ? afterSave : null}
      {save.isError ? (
        <Text style={text.error} accessibilityRole="alert" testID="region-error">
          {save.error instanceof Error ? save.error.message : 'Could not save. Please try again.'}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.sm,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.card,
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  text: { flex: 1, gap: 2 },
  title: { fontFamily: fontFamily.bold, fontSize: fontSize.body, color: colors.ink },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
