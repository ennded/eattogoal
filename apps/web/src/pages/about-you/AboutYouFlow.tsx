import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FlowHeader } from '../../components/FlowHeader';
import { PhoneShell } from '../../components/PhoneShell';
import { useProfileStore } from '../../stores/profileStore';
import { Step1Body } from './Step1Body';
import { Step2Activity } from './Step2Activity';
import { Step3FoodHabits } from './Step3FoodHabits';
import { Step4BudgetHousehold } from './Step4BudgetHousehold';
import { Step5HealthCheck } from './Step5HealthCheck';
import { Step6Consents } from './Step6Consents';

const TOTAL_STEPS = 6;

// The mockups group the screens into "Step 2 of 3" (body, activity) and "Step 3 of 3" (the rest).
const STEP_LABELS = [
  'Step 2 of 3',
  'Step 2 of 3',
  'Step 3 of 3',
  'Step 3 of 3',
  'Step 3 of 3',
  'Step 3 of 3',
];

// Progress bar widths from the mockups (screens 07 to 12), consents is the last screen.
const STEP_PROGRESS = [40, 60, 72, 84, 95, 100];
const BODY_HEIGHT_WEIGHT_PROGRESS = 50;

export function AboutYouFlow() {
  const navigate = useNavigate();
  const { currentStep, setCurrentStep } = useProfileStore();
  // Body step has two screens (gender and age, then height and weight). UI only.
  const [bodyPart, setBodyPart] = useState<0 | 1>(0);

  function next() {
    setCurrentStep(Math.min(currentStep + 1, TOTAL_STEPS - 1));
  }

  function back() {
    if (currentStep === 0) {
      if (bodyPart === 1) {
        setBodyPart(0);
      } else {
        navigate(-1);
      }
    } else {
      setCurrentStep(currentStep - 1);
    }
  }

  function handleEligible() {
    next();
  }

  function handleIneligible() {
    navigate('/about-you/doctor');
  }

  function handleConsentsNext() {
    navigate('/about-you/targets');
  }

  const progress =
    currentStep === 0 && bodyPart === 1 ? BODY_HEIGHT_WEIGHT_PROGRESS : STEP_PROGRESS[currentStep];

  return (
    <PhoneShell>
      <FlowHeader label={STEP_LABELS[currentStep]} progress={progress} onBack={back} />

      {currentStep === 0 && <Step1Body part={bodyPart} onPartChange={setBodyPart} onNext={next} />}
      {currentStep === 1 && <Step2Activity onNext={next} />}
      {currentStep === 2 && <Step3FoodHabits onNext={next} />}
      {currentStep === 3 && <Step4BudgetHousehold onNext={next} />}
      {currentStep === 4 && (
        <Step5HealthCheck onEligible={handleEligible} onIneligible={handleIneligible} />
      )}
      {currentStep === 5 && <Step6Consents onNext={handleConsentsNext} />}
    </PhoneShell>
  );
}
