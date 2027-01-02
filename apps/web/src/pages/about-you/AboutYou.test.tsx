import { describe, expect, it, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useProfileStore } from '../../stores/profileStore';
import { AboutYouFlow } from './AboutYouFlow';
import { DoctorScreen } from './DoctorScreen';
import { TargetsScreen } from './TargetsScreen';
import { Step5HealthCheck } from './Step5HealthCheck';
import { Step6Consents } from './Step6Consents';
import { apiGet, apiPost } from '../../lib/api';

// Silence actual fetch calls
vi.mock('../../lib/api', () => ({
  apiPut: vi.fn().mockResolvedValue({}),
  apiPost: vi.fn().mockResolvedValue({ eligible: true, doctorMessage: false }),
  apiGet: vi.fn().mockResolvedValue({
    targets: {
      calcVersion: '1.0.0',
      calories: 2820,
      protein: 115,
      fat: 78,
      carbs: 352,
      bmr: 1800,
      tdee: 2560,
    },
    mealSplit: {
      breakfast: { calories: 705, protein: 29 },
      lunch: { calories: 987, protein: 35 },
      snack: { calories: 282, protein: 17 },
      dinner: { calories: 846, protein: 34 },
    },
  }),
}));

function renderFlow() {
  return render(
    <MemoryRouter>
      <AboutYouFlow />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  useProfileStore.getState().reset();
  localStorage.clear();
});

// ─── Step validation ─────────────────────────────────────────────────────────

describe('AboutYouFlow step 1 (Body) validation', () => {
  it('shows step 1 heading', () => {
    renderFlow();
    expect(screen.getByText('Tell us a little about you')).toBeTruthy();
  });

  it('shows age on the first body screen, then height and weight', async () => {
    // Gender and age are saved in the store so Continue can move to the next screen.
    useProfileStore.getState().setBody({ age: 27, sex: 'male' });
    renderFlow();
    expect(screen.getByLabelText('Age')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));
    await waitFor(() => {
      expect(screen.getByLabelText('Height (cm)')).toBeTruthy();
    });
    expect(screen.getByLabelText('Weight (kg)')).toBeTruthy();
  });

  it('offers four gender choices', () => {
    renderFlow();
    for (const name of ['Male', 'Female', 'Other', 'Prefer not to say']) {
      expect(screen.getByRole('button', { name })).toBeTruthy();
    }
  });

  it('shows step progress "Step 2 of 3"', () => {
    renderFlow();
    expect(screen.getByText('Step 2 of 3')).toBeTruthy();
  });
});

// ─── Failed validation shows messages and does not throw ─────────────────────

describe('Form validation errors (zodResolver + Zod 4)', () => {
  it('body screen: shows the age error and stays on the screen', async () => {
    useProfileStore.getState().setBody({ age: 15, sex: 'male' });
    renderFlow();
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));
    expect(await screen.findByText('Must be at least 18')).toBeTruthy();
    // Still on the first body screen, height and weight not shown
    expect(screen.queryByLabelText('Height (cm)')).toBeNull();
  });

  it('body screen: shows an error when gender is not chosen', async () => {
    useProfileStore.getState().setBody({ age: 27 });
    renderFlow();
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));
    await waitFor(() => {
      expect(document.querySelector('p.text-danger')).not.toBeNull();
    });
    expect(screen.queryByLabelText('Height (cm)')).toBeNull();
  });

  it('consent step: shows the error when the box is not ticked', async () => {
    render(
      <MemoryRouter>
        <Step6Consents onNext={vi.fn()} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: /see my targets/i }));
    expect(
      await screen.findByText('You must accept data processing to continue'),
    ).toBeTruthy();
  });
});

// ─── Resume from store ───────────────────────────────────────────────────────

describe('AboutYouFlow resume', () => {
  it('resumes at step 3 when currentStep is 2 in the store', () => {
    useProfileStore.getState().setCurrentStep(2);
    renderFlow();
    expect(screen.getByText('Step 3 of 3')).toBeTruthy();
    expect(screen.getByText('What do you eat?')).toBeTruthy();
  });

  it('offers the West and East & North-East regions', () => {
    useProfileStore.getState().setCurrentStep(2);
    renderFlow();
    expect(screen.getByRole('button', { name: 'West' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'East & North-East' })).toBeTruthy();
  });

  it('shows activity step heading when currentStep is 1', () => {
    useProfileStore.getState().setCurrentStep(1);
    renderFlow();
    expect(screen.getByText('How active is your week?')).toBeTruthy();
  });
});

// ─── Doctor screen ───────────────────────────────────────────────────────────

describe('DoctorScreen', () => {
  it('renders the please consult a doctor message', () => {
    render(
      <MemoryRouter>
        <DoctorScreen />
      </MemoryRouter>,
    );
    expect(screen.getByText("Let's check with your doctor first")).toBeTruthy();
    expect(screen.getByText(/It helps us know if a plan is right for you\./)).toBeTruthy();
    expect(screen.getByText('We saved only your yes or no, not which condition. If your situation changes, open the Eat2Goal app and tap Change my answers.')).toBeTruthy();
    // The web Profile page is empty, so nothing may send people there.
    expect(screen.queryByText(/profile/i)).toBeNull();
  });

  it('renders the go back to login button', () => {
    render(
      <MemoryRouter>
        <DoctorScreen />
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: /go back to login/i })).toBeTruthy();
  });
});

// ─── Targets screen ──────────────────────────────────────────────────────────

describe('TargetsScreen', () => {
  it('renders calorie target from API', async () => {
    render(
      <MemoryRouter>
        <TargetsScreen />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByText('2,820')).toBeTruthy();
    });
  });

  it('targets that cannot be loaded: the message and Try again, which then works', async () => {
    vi.mocked(apiGet).mockRejectedValueOnce(new Error("We can't open your saved answers right now. Nothing was changed. Please try again."));
    render(
      <MemoryRouter>
        <TargetsScreen />
      </MemoryRouter>,
    );
    expect((await screen.findByRole('alert')).textContent).toMatch(/can't open your saved answers/);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('2,820')).toBeTruthy();
  });

  it('renders macro bars with Protein, Carbs, Fat labels', async () => {
    render(
      <MemoryRouter>
        <TargetsScreen />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByText('Protein')).toBeTruthy();
      expect(screen.getByText('Carbs')).toBeTruthy();
      expect(screen.getByText('Fat')).toBeTruthy();
    });
  });

  it('renders meal split rows', async () => {
    render(
      <MemoryRouter>
        <TargetsScreen />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByText('Breakfast')).toBeTruthy();
      expect(screen.getByText('Lunch')).toBeTruthy();
      expect(screen.getByText('Snack')).toBeTruthy();
      expect(screen.getByText('Dinner')).toBeTruthy();
    });
  });

  it('opens the Why sheet when the button is clicked', async () => {
    render(
      <MemoryRouter>
        <TargetsScreen />
      </MemoryRouter>,
    );
    await waitFor(() => screen.getByText('Why these numbers?'));
    fireEvent.click(screen.getByText('Why these numbers?'));
    expect(screen.getByText('How we worked it out')).toBeTruthy();
  });

  it('does not say that a dietitian checked the rules', async () => {
    render(
      <MemoryRouter>
        <TargetsScreen />
      </MemoryRouter>,
    );
    await screen.findByText('2,820');
    expect(screen.queryByText(/dietitian-checked/i)).toBeNull();
  });
});

// ─── Health check: memory-only ───────────────────────────────────────────────

describe('Step5HealthCheck — no localStorage persistence', () => {
  it('health answers are NOT stored in the profile store after a successful check', async () => {
    // The store should never have health check data
    const store = useProfileStore.getState();
    // Type check: there is no healthAnswers key on the store
    expect('healthAnswers' in store).toBe(false);
  });
});

// ─── Health check: one list, one yes/no ──────────────────────────────────────

describe('Step5HealthCheck', () => {
  function renderCheck() {
    const onEligible = vi.fn();
    const onIneligible = vi.fn();
    render(<Step5HealthCheck onEligible={onEligible} onIneligible={onIneligible} />);
    return { onEligible, onIneligible };
  }

  it('male: does not list pregnancy, breastfeeding or PCOS', () => {
    useProfileStore.getState().setBody({ sex: 'male' });
    renderCheck();
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
    expect(screen.getByText(/This helps us know if a plan is right for you\./)).toBeTruthy();
    expect(screen.queryByText(/pregnant/i)).toBeNull();
    expect(screen.queryByText('PCOS')).toBeNull();
  });

  it.each(['female', 'other', 'prefer_not_to_say', undefined])('%s: lists everything', (sex) => {
    useProfileStore.getState().setBody({ sex });
    renderCheck();
    expect(screen.getAllByRole('listitem')).toHaveLength(6);
    expect(screen.getByText('Pregnant or breastfeeding')).toBeTruthy();
  });

  it('"No, none of these" sends one no and moves on', async () => {
    const { onEligible, onIneligible } = renderCheck();
    fireEvent.click(screen.getByRole('button', { name: 'No, none of these' }));
    await waitFor(() => expect(onEligible).toHaveBeenCalled());
    expect(apiPost).toHaveBeenLastCalledWith('/profile/health-check', { anyApply: false });
    expect(onIneligible).not.toHaveBeenCalled();
  });

  it('"Yes, one or more" opens the doctor message', async () => {
    vi.mocked(apiPost).mockResolvedValueOnce({ eligible: false, doctorMessage: true });
    const { onEligible, onIneligible } = renderCheck();
    fireEvent.click(screen.getByRole('button', { name: 'Yes, one or more' }));
    await waitFor(() => expect(onIneligible).toHaveBeenCalled());
    expect(apiPost).toHaveBeenLastCalledWith('/profile/health-check', { anyApply: true });
    expect(onEligible).not.toHaveBeenCalled();
  });
});
