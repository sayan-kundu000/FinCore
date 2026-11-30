'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiFetch, type AuthSessionUser } from '@/lib/api';
import { LoginSchema, RegisterSchema } from '@/lib/schemas';
import { useAuth } from '@/components/Providers';

const DEMO_ACCOUNTS = [
  { email: 'alice@fincore.sim', role: 'Customer', desc: 'Checking & Savings ($35k simulated)' },
  { email: 'bob@fincore.sim', role: 'Customer', desc: 'Peer recipient ($15k simulated)' },
  { email: 'support@fincore.sim', role: 'Support Agent', desc: 'Disputes & customer support (MFA enabled)' },
  { email: 'ops@fincore.sim', role: 'Operations Analyst', desc: 'Risk alerts, reconciliation, audit logs' },
  { email: 'finance@fincore.sim', role: 'Finance Admin', desc: 'Refunds, reversals, wallet freezes' },
  { email: 'admin@fincore.sim', role: 'Platform Admin', desc: 'Full platform governance' },
];

export default function LoginPage() {
  const router = useRouter();
  const { setSession } = useAuth();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('alice@fincore.sim');
  const [password, setPassword] = useState('FinCoreDemo!2026');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('+1-555-0190');
  const [transactionPin, setTransactionPin] = useState('1234');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        const valid = LoginSchema.parse({ email, password });
        const data = await apiFetch<{
          accessToken: string;
          refreshToken: string;
          mfaRequired?: boolean;
          user: AuthSessionUser;
        }>('/auth/login', { method: 'POST', body: JSON.stringify(valid) });
        setSession(data);
        router.push(data.user.role === 'customer' ? '/dashboard' : '/ops');
      } else {
        const valid = RegisterSchema.parse({ email, fullName, password, phone, transactionPin });
        const data = await apiFetch<{
          accessToken: string;
          refreshToken: string;
          user: AuthSessionUser;
        }>('/auth/register', { method: 'POST', body: JSON.stringify(valid) });
        setSession(data);
        router.push('/dashboard');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col justify-center py-10 px-4">
      <div className="max-w-4xl w-full mx-auto grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-7">
          <div className="flex items-center justify-between mb-6">
            <h1 className="text-xl font-bold text-slate-900">
              {mode === 'login' ? 'Sign in to FinCore' : 'Create Simulated Account'}
            </h1>
            <button
              type="button"
              onClick={() => {
                setMode(mode === 'login' ? 'register' : 'login');
                setError(null);
              }}
              className="text-xs font-semibold text-brand-600 hover:underline"
            >
              {mode === 'login' ? 'Register new customer' : 'Back to Sign In'}
            </button>
          </div>

          {error && (
            <div role="alert" className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
                  <input
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Alex Taylor"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Phone (Simulated)</label>
                    <input
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Transaction PIN</label>
                    <input
                      required
                      value={transactionPin}
                      onChange={(e) => setTransactionPin(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                    />
                  </div>
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-lg bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white font-semibold text-sm transition"
            >
              {submitting ? 'Authenticating...' : mode === 'login' ? 'Sign In' : 'Create Simulated Account'}
            </button>
          </form>
        </div>

        <div className="bg-slate-900 text-slate-100 rounded-2xl p-6 space-y-4">
          <div>
            <h2 className="text-base font-bold">Synthetic Demo Role Switcher</h2>
            <p className="text-xs text-slate-400 mt-1">
              Click any role below to autofill credentials (Password: <code className="text-sky-300">FinCoreDemo!2026</code> · PIN: <code className="text-sky-300">1234</code> · MFA test code: <code className="text-sky-300">654321</code>).
            </p>
          </div>
          <div className="space-y-2">
            {DEMO_ACCOUNTS.map((acc) => (
              <button
                key={acc.email}
                type="button"
                onClick={() => {
                  setMode('login');
                  setEmail(acc.email);
                  setPassword('FinCoreDemo!2026');
                }}
                className="w-full text-left p-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 transition"
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-white">{acc.role}</span>
                  <span className="text-xs font-mono text-sky-300">{acc.email}</span>
                </div>
                <p className="text-xs text-slate-400 mt-0.5">{acc.desc}</p>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
