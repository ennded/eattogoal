import { useRouter } from 'expo-router';
import { BackHeader } from '../../src/components/BackHeader';
import { Button } from '../../src/components/Button';
import { DoctorMessage } from '../../src/components/DoctorMessage';
import { useGoBack } from '../../src/components/profile/EditScreen';

/** The doctor message for someone who wants to lose weight below a healthy weight. */
export default function LowWeightScreen() {
  const router = useRouter();
  const goBack = useGoBack();
  return (
    <DoctorMessage
      header={<BackHeader title="Your weight" onBack={goBack} />}
      why="Your weight is on the low side for your height. Before you lose more, please talk to a doctor or a registered dietitian who knows you."
      next="Choose another goal any time. If your weight changes, add it to your weight log and we check again."
      footer={
        <>
          <Button title="Choose another goal" onPress={() => router.replace('/edit/goal')} testID="low-weight-goal" />
          <Button title="Back" variant="secondary" onPress={goBack} testID="low-weight-back" />
        </>
      }
    />
  );
}
