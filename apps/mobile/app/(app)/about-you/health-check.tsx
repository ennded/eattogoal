import { useRouter } from 'expo-router';
import { FlowHeader } from '../../../src/components/FlowHeader';
import { HealthCheckForm } from '../../../src/components/profile/HealthCheckForm';

export default function HealthCheckScreen() {
  const router = useRouter();
  return (
    <HealthCheckForm
      header={<FlowHeader title="Step 3 of 3" progress={95} onBack={() => router.dismissTo('/about-you/budget')} />}
      onEligible={() => router.push('/about-you/consents')}
    />
  );
}
