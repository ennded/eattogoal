import { useNavigate } from 'react-router-dom';
import { useProfileStore } from '../../stores/profileStore';
import { Step1Body } from './Step1Body';
import { Step2Activity } from './Step2Activity';
import { Step3FoodHabits } from './Step3FoodHabits';
import { Step4BudgetHousehold } from './Step4BudgetHousehold';
import { Step5HealthCheck } from './Step5HealthCheck';
import { Step6Consents } from './Step6Consents';

const STEP_LABELS = ['Body', 'Activity', 'Food habits', 'Budget', 'Health', 'Consents'];
const TOTAL_STEPS = STEP_LABELS.length;

const STEP_HEADINGS = [
  'Tell us about your body',
  'Your activity level',
  'Your food preferences',
  'Budget & household',
  'Health questions',
  'Consent',
];

function ProgressBar({ current, total }: { current: number; total: number }) {
  return (
    <div className="mb-6">
      <div className="mb-2 flex items-center justify-between text-xs text-ink-soft">
        <span>
          Step {current + 1} of {total}
        </span>
        <span>{STEP_LABELS[current]}</span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-line">
        <div
          className="h-full rounded-full bg-primary transition-all duration-300"
          style={{ width: `${((current + 1) / total) * 100}%` }}
        />
      </div>
    </div>
  );
}

export function AboutYouFlow() {
  const navigate = useNavigate();
  const { currentStep, setCurrentStep } = useProfileStore();

  function next() {
    setCurrentStep(Math.min(currentStep + 1, TOTAL_STEPS - 1));
  }

  function back() {
    if (currentStep === 0) {
      navigate(-1);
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

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-[480px] flex-col bg-page px-6 pb-10 pt-8">
      <ProgressBar current={currentStep} total={TOTAL_STEPS} />

      <h1 className="mb-6 text-2xl font-bold text-ink">{STEP_HEADINGS[currentStep]}</h1>

      {currentStep === 0 && <Step1Body onNext={next} />}
      {currentStep === 1 && <Step2Activity onNext={next} onBack={back} />}
      {currentStep === 2 && <Step3FoodHabits onNext={next} onBack={back} />}
      {currentStep === 3 && <Step4BudgetHousehold onNext={next} onBack={back} />}
      {currentStep === 4 && (
        <Step5HealthCheck onEligible={handleEligible} onIneligible={handleIneligible} onBack={back} />
      )}
      {currentStep === 5 && <Step6Consents onNext={handleConsentsNext} onBack={back} />}
    </div>
  );
}
