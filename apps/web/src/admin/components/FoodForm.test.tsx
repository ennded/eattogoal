import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { FoodForm } from './FoodForm';

describe('FoodForm: yield factor', () => {
  it('saves it, clears it, and may be left empty', async () => {
    const onSubmit = vi.fn();
    render(<FoodForm onSubmit={onSubmit} isSubmitting={false} />);
    const add = async (name: string, factor: string) => {
      fireEvent.change(screen.getByLabelText(/^name/i), { target: { value: name } });
      fireEvent.change(screen.getByLabelText(/yield factor/i), { target: { value: factor } });
      const calls = onSubmit.mock.calls.length;
      fireEvent.click(screen.getByRole('button', { name: /add food/i }));
      await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(calls + 1));
      return onSubmit.mock.calls[calls]![0] as { yieldFactor?: number };
    };
    expect((await add('Rice', '2.8')).yieldFactor).toBe(2.8);
    await waitFor(() => expect(screen.getByLabelText(/yield factor/i)).toHaveValue(null));
    expect((await add('Banana', '')).yieldFactor).toBeUndefined();
  });

  it('saves the display name, and none when it is empty', async () => {
    const onSubmit = vi.fn();
    render(<FoodForm onSubmit={onSubmit} isSubmitting={false} />);
    fireEvent.change(screen.getByLabelText(/^name/i), { target: { value: 'Spinach' } });
    fireEvent.change(screen.getByLabelText(/display name/i), { target: { value: 'Palak (Spinach)' } });
    fireEvent.click(screen.getByRole('button', { name: /add food/i }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0]![0]).toMatchObject({ name: 'Spinach', displayName: 'Palak (Spinach)' });
    fireEvent.change(screen.getByLabelText(/^name/i), { target: { value: 'Rice' } });
    fireEvent.change(screen.getByLabelText(/display name/i), { target: { value: '  ' } });
    fireEvent.click(screen.getByRole('button', { name: /add food/i }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(2));
    expect(onSubmit.mock.calls[1]![0].displayName).toBeUndefined();
  });

  it('saves the gluten-free certificate of oats', async () => {
    const onSubmit = vi.fn();
    render(<FoodForm onSubmit={onSubmit} isSubmitting={false} />);
    fireEvent.change(screen.getByLabelText(/^name/i), { target: { value: 'Oats' } });
    fireEvent.click(screen.getByLabelText(/certified gluten-free/i));
    fireEvent.click(screen.getByRole('button', { name: /add food/i }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0]![0].certifiedGlutenFree).toBe(true);
  });

  it('refuses 0', async () => {
    const onSubmit = vi.fn();
    render(<FoodForm onSubmit={onSubmit} isSubmitting={false} />);
    fireEvent.change(screen.getByLabelText(/^name/i), { target: { value: 'Rice' } });
    fireEvent.change(screen.getByLabelText(/yield factor/i), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: /add food/i }));
    expect(await screen.findByText(/>0/)).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
