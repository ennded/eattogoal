import { useNavigate } from 'react-router-dom';
import { RefreshCw, Stethoscope } from 'lucide-react';
import { Button } from '../../components/Button';
import { FlowHeader } from '../../components/FlowHeader';
import { PhoneShell } from '../../components/PhoneShell';
import { useProfileStore } from '../../stores/profileStore';

export function DoctorScreen() {
  const navigate = useNavigate();
  const { reset } = useProfileStore();

  function handleLogout() {
    reset();
    navigate('/login');
  }

  return (
    <PhoneShell>
      <FlowHeader onBack={() => navigate(-1)} />

      <div className="flex flex-1 flex-col gap-5 px-5 pt-10">
        <div className="flex h-[72px] w-[72px] items-center justify-center rounded-full bg-primary-tint text-primary">
          <Stethoscope size={36} aria-hidden="true" />
        </div>

        <div className="flex flex-col gap-2.5">
          <h1 className="text-[26px] font-extrabold leading-[1.2] text-ink">
            Let&apos;s check with your doctor first
          </h1>
          <p className="text-base leading-[1.55] text-ink">
            Thank you for telling us. With a health condition, your calories and protein should be
            set by a doctor or a registered dietitian who knows you.
          </p>
          <p className="text-[15px] leading-[1.55] text-ink-soft">
            This is not about anything being wrong. It&apos;s how we keep every plan safe.
          </p>
        </div>

        <div className="flex flex-col gap-3.5 rounded-[20px] border border-line bg-card p-4">
          <span className="text-[15px] font-bold text-ink">What you can do now</span>
          <div className="flex items-start gap-3">
            <RefreshCw size={22} className="shrink-0 text-primary" aria-hidden="true" />
            <span className="text-sm leading-[1.45] text-ink">
              We saved only your yes or no, not which condition. If your situation changes, you can
              re-take the health check from your Profile page.
            </span>
          </div>
        </div>
      </div>

      <div className="px-5 pb-6 pt-3">
        <Button size="lg" className="w-full" onClick={handleLogout}>
          Go back to login
        </Button>
      </div>
    </PhoneShell>
  );
}
