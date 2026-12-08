import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { BottomTabBar } from './BottomTabBar';

describe('BottomTabBar', () => {
  it('renders all 5 tabs', () => {
    render(
      <MemoryRouter>
        <BottomTabBar />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: /home/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /plan/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /grocery/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /progress/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /profile/i })).toBeInTheDocument();

    expect(screen.getAllByRole('link')).toHaveLength(5);
  });
});
