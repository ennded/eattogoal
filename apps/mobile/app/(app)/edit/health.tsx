import { useQueryClient } from '@tanstack/react-query';
import { BackHeader } from '../../../src/components/BackHeader';
import { useGoBack } from '../../../src/components/profile/EditScreen';
import { HealthCheckForm } from '../../../src/components/profile/HealthCheckForm';
import { useAuthStore } from '../../../src/stores/authStore';
import { useProfileDraftStore } from '../../../src/stores/profileDraftStore';

/** The health check again, from Profile, or after a new gender. */
export default function EditHealthScreen() {
  const goBack = useGoBack();
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.user?.id);
  return (
    <HealthCheckForm
      header={<BackHeader title="Health check" onBack={goBack} />}
      onEligible={() => {
        // The answer is not kept on the phone.
        useProfileDraftStore.getState().reset();
        for (const key of ['profile', 'plan', 'targets']) void queryClient.invalidateQueries({ queryKey: [key, userId] });
        goBack();
      }}
    />
  );
}
