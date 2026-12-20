import { describe, expect, it, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { GoalsPage } from './GoalsPage';
import { useGoalStore } from '../stores/goalStore';

function renderGoalsPage() {
  return render(
    <MemoryRouter>
      <GoalsPage />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  useGoalStore.getState().clearGoals();
  localStorage.clear();
});

describe('GoalsPage', () => {
  it('renders 8 selectable goal cards and 3 coming-soon cards', () => {
    renderGoalsPage();
    // All 8 selectable cards should be present
    expect(screen.getByText('Lose weight')).toBeTruthy();
    expect(screen.getByText('Gain weight')).toBeTruthy();
    expect(screen.getByText('Build muscle')).toBeTruthy();
    expect(screen.getByText('Eat healthy')).toBeTruthy();
    expect(screen.getByText('More protein')).toBeTruthy();
    expect(screen.getByText('Eat on a budget')).toBeTruthy();
    expect(screen.getByText('Quick meals')).toBeTruthy();
    expect(screen.getByText('Home-style food')).toBeTruthy();
    // Coming-soon cards
    const comingSoon = screen.getAllByText('Coming soon');
    expect(comingSoon).toHaveLength(3);
  });

  it('Continue button is disabled until a main goal is selected', () => {
    renderGoalsPage();
    const continueBtn = screen.getByRole('button', { name: /continue/i });
    expect(continueBtn).toBeDisabled();
  });

  it('enables Continue after selecting a main goal', () => {
    renderGoalsPage();
    fireEvent.click(screen.getByText('Lose weight'));
    const continueBtn = screen.getByRole('button', { name: /continue/i });
    expect(continueBtn).not.toBeDisabled();
  });

  it('replaces the existing main goal when another main goal is clicked', () => {
    renderGoalsPage();
    fireEvent.click(screen.getByText('Lose weight'));
    fireEvent.click(screen.getByText('Gain weight'));

    // Lose weight card should no longer be selected (aria-pressed=false)
    const loseCard = screen.getByText('Lose weight').closest('button') as HTMLButtonElement;
    expect(loseCard.getAttribute('aria-pressed')).toBe('false');

    const gainCard = screen.getByText('Gain weight').closest('button') as HTMLButtonElement;
    expect(gainCard.getAttribute('aria-pressed')).toBe('true');
  });

  it('shows an error and blocks selection after 3 cards are picked', () => {
    renderGoalsPage();
    fireEvent.click(screen.getByText('Lose weight'));
    fireEvent.click(screen.getByText('More protein'));
    fireEvent.click(screen.getByText('Quick meals'));
    // 4th click should be blocked
    fireEvent.click(screen.getByText('Eat on a budget'));
    expect(screen.getByText(/at most 3/i)).toBeTruthy();
  });

  it('deselects a card when clicked again', () => {
    renderGoalsPage();
    fireEvent.click(screen.getByText('More protein'));
    const card = screen.getByText('More protein').closest('button') as HTMLButtonElement;
    expect(card.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByText('More protein'));
    expect(card.getAttribute('aria-pressed')).toBe('false');
  });
});
