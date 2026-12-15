import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/Button';
import { useProfileStore } from '../../stores/profileStore';

export function DoctorScreen() {
  const navigate = useNavigate();
  const { reset } = useProfileStore();

  function handleLogout() {
    reset();
    navigate('/login');
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-page px-6 pb-10 pt-12">
      <div className="w-full max-w-sm text-center">
        <div className="mb-6 flex justify-center">
          <div className="flex h-20 w-20 items-center justify-center rounded-full bg-warning/10">
            <span className="text-4xl" role="img" aria-label="Doctor">
              🩺
            </span>
          </div>
        </div>

        <h1 className="mb-3 text-2xl font-bold text-ink">Please consult a doctor</h1>
        <p className="mb-6 text-sm text-ink-soft">
          Based on your health answers, we recommend you speak to a qualified doctor or
          dietitian before starting any new meal plan. Eat2Goal is not designed for your
          current health situation.
        </p>

        <div className="rounded-xl border border-warning/30 bg-warning/5 p-4 text-left">
          <p className="text-xs text-ink-soft">
            Your answers have been saved securely. If your situation changes, you can re-take
            the health check from your Profile page.
          </p>
        </div>

        <Button variant="secondary" className="mt-8 w-full" onClick={handleLogout}>
          Go back to login
        </Button>
      </div>
    </div>
  );
}
