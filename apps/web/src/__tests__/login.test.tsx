import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import LoginPage from '../app/login/page';
import { Providers } from '../components/Providers';
import { TransferSchema } from '../lib/schemas';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/login',
}));

describe('FinCore Frontend Validation & Auth UI (Assessment 01)', () => {
  it('renders login page with synthetic demo role switcher and toggles to registration', () => {
    render(
      <Providers>
        <LoginPage />
      </Providers>
    );

    expect(screen.getByText('Sign in to FinCore')).toBeInTheDocument();
    expect(screen.getByText('Operations Analyst')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Register new customer'));
    expect(screen.getByText('Full Name')).toBeInTheDocument();
  });

  it('rejects invalid transfer amounts in client Zod schema before submission', () => {
    const bad = TransferSchema.safeParse({
      sourceAccountId: '22222222-2222-4000-8000-000000000001',
      destinationAccountNumber: 'FC-USD-10000003',
      amount: '-50.00',
      currency: 'USD',
    });
    expect(bad.success).toBe(false);

    const good = TransferSchema.safeParse({
      sourceAccountId: '22222222-2222-4000-8000-000000000001',
      destinationAccountNumber: 'FC-USD-10000003',
      amount: '125.50',
      currency: 'USD',
    });
    expect(good.success).toBe(true);
  });
});
