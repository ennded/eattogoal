import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LoginPage } from './LoginPage';

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return { ...actual, useNavigate: () => mockNavigate };
});

function renderLoginPage() {
  return render(
    <MemoryRouter>
      <LoginPage />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mockNavigate.mockReset();
  vi.restoreAllMocks();
});

describe('LoginPage', () => {
  it('renders phone input and Send OTP button', () => {
    renderLoginPage();
    expect(screen.getByRole('button', { name: /send otp/i })).toBeTruthy();
    expect(screen.getByRole('textbox')).toBeTruthy();
  });

  it('Send OTP button is disabled for an invalid phone', () => {
    renderLoginPage();
    const btn = screen.getByRole('button', { name: /send otp/i });
    expect(btn).toBeDisabled();
  });

  it('enables Send OTP button for a valid 10-digit number', () => {
    renderLoginPage();
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: '9876543210' } });
    const btn = screen.getByRole('button', { name: /send otp/i });
    expect(btn).not.toBeDisabled();
  });

  it('navigates to /login/otp after successful OTP send', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ message: 'OTP sent' }),
    });

    renderLoginPage();
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: '9876543210' } });
    fireEvent.click(screen.getByRole('button', { name: /send otp/i }));

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith('/login/otp', expect.objectContaining({ state: { phone: '+919876543210' } }));
    });
  });

  it('shows an error message on API failure', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      json: async () => ({ error: { message: 'Rate limited' } }),
    });

    renderLoginPage();
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: '9876543210' } });
    fireEvent.click(screen.getByRole('button', { name: /send otp/i }));

    await waitFor(() => {
      expect(screen.getByText('Rate limited')).toBeTruthy();
    });
  });
});
