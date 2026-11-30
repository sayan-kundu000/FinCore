'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, Lock, ShieldCheck, Sparkles } from 'lucide-react';
import { apiFetch, type AuthSessionUser } from '@/lib/api';
import { LoginSchema, RegisterSchema } from '@/lib/schemas';
import { useAuth } from '@/components/Providers';

const DEMO_ACCOUNTS = [
  {
    email: 'alice@fincore.sim',
    role: 'Customer',
    badge: 'bg-sky-500/15 text-sky-300 border-sky-400/25',
    desc: 'Checking & Savings ($35,000 simulated)',
    target: '/dashboard',
  },
  {
    email: 'bob@fincore.sim',
    role: 'Customer',
    badge: 'bg-sky-500/15 text-sky-300 border-sky-400/25',
    desc: 'Peer recipient ($15,000 simulated)',
    target: '/dashboard',
  },
  {
    email: 'support@fincore.sim',
    role: 'Support Agent',
    badge: 'bg-violet-500/15 text-violet-300 border-violet-400/25',
    desc: 'Disputes & customer support (MFA code: 654321)',
    target: '/disputes',
  },
  {
    email: 'ops@fincore.sim',
    role: 'Operations Analyst',
    badge: 'bg-amber-500/15 text-amber-300 border-amber-400/25',
    desc: 'Risk alerts, reconciliation, audit logs',
    target: '/ops',
  },
  {
    email: 'finance@fincore.sim',
    role: 'Finance Admin',
    badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/25',
    desc: 'Refunds, reversals, wallet freezes',
    target: '/ops',
  },
  {
    email: 'admin@fincore.sim',
    role: 'Platform Admin',
    badge: 'bg-rose-500/15 text-rose-300 border-rose-400/25',
    desc: 'Full platform governance & controls',
    target: '/ops',
  },
];

export default function LoginPage() {
  const router = useRouter();
  const { setSession } = useAuth();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('alice@fincore.sim');
  const [password, setPassword] = useState('FinCoreDemo!2026');
  const [showPassword, setShowPassword] = useState(false);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('+1-555-0190');
  const [transactionPin, setTransactionPin] = useState('1234');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function performLogin(targetEmail: string, targetPassword: string) {
    setError(null);
    setSubmitting(true);
    try {
      const valid = LoginSchema.parse({ email: targetEmail, password: targetPassword });
      const data = await apiFetch<{
        accessToken: string;
        refreshToken: string;
        mfaRequired?: boolean;
        user: AuthSessionUser;
      }>('/auth/login', { method: 'POST', body: JSON.stringify(valid) });
      setSession(data);
      const nextRoute =
        data.user.role === 'customer'
          ? '/dashboard'
          : data.user.role === 'support_agent'
            ? '/disputes'
            : '/ops';
      router.push(nextRoute);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (mode === 'login') {
      await performLogin(email, password);
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const valid = RegisterSchema.parse({ email, fullName, password, phone, transactionPin });
      const data = await apiFetch<{
        accessToken: string;
        refreshToken: string;
        user: AuthSessionUser;
      }>('/auth/register', { method: 'POST', body: JSON.stringify(valid) });
      setSession(data);
      router.push('/dashboard');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#f4f6fb] flex flex-col">
      <div className="bg-[#090f1c] text-slate-300 text-[11px] font-medium py-1.5 px-4 border-b border-slate-800 text-center">
        SIMULATED ENVIRONMENT — EDUCATIONAL TEST ACCOUNTS ONLY · DO NOT ENTER REAL PASSWORDS OR BANKING DATA
      </div>

      <div className="max-w-5xl w-full mx-auto px-4 pt-6 flex items-center justify-between">
        <Link href="/" className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 hover:text-slate-900">
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to FinCore Overview
        </Link>
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-brand-500 to-emerald-500 text-white text-xs font-extrabold">
            FC
          </span>
          FinCore Sandbox
        </div>
      </div>

      <div className="flex-1 flex items-center justify-center py-8 px-4">
        <div className="max-w-5xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-6 bg-white rounded-2xl shadow-card border border-slate-200 p-7 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2 mb-6">
                <div>
                  <h1 className="text-xl font-bold text-slate-900">
                    {mode === 'login' ? 'Sign in to FinCore' : 'Create Simulated Account'}
                  </h1>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {mode === 'login'
                      ? 'Authenticate with a seeded synthetic persona or your test account.'
                      : 'Provision a new simulated customer wallet funded with starter sandbox balance.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMode(mode === 'login' ? 'register' : 'login');
                    setError(null);
                  }}
                  className="text-xs font-semibold text-brand-600 hover:text-brand-700 hover:underline shrink-0"
                >
                  {mode === 'login' ? 'Register new customer' : 'Back to Auth Form'}
                </button>
              </div>

              {error && (
                <div
                  role="alert"
                  className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800"
                >
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                {mode === 'register' && (
                  <>
                    <div>
                      <label htmlFor="reg-fullname" className="block text-xs font-semibold text-slate-700 mb-1">
                        Full Name
                      </label>
                      <input
                        id="reg-fullname"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Alex Taylor"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:border-brand-500"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="reg-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                          Phone (Simulated)
                        </label>
                        <input
                          id="reg-phone"
                          required
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                        />
                      </div>
                      <div>
                        <label htmlFor="reg-pin" className="block text-xs font-semibold text-slate-700 mb-1">
                          4-Digit Transfer PIN
                        </label>
                        <input
                          id="reg-pin"
                          required
                          value={transactionPin}
                          onChange={(e) => setTransactionPin(e.target.value)}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-mono"
                        />
                      </div>
                    </div>
                  </>
                )}

                <div>
                  <label htmlFor="auth-email" className="block text-xs font-semibold text-slate-700 mb-1">
                    Email Address
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:border-brand-500"
                  />
                </div>

                <div>
                  <label htmlFor="auth-password" className="block text-xs font-semibold text-slate-700 mb-1">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-slate-300 text-sm focus:border-brand-500"
                    />
                    <button
                      type="button"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 px-4 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white font-semibold text-sm transition shadow-sm"
                >
                  {submitting ? 'Authenticating...' : mode === 'login' ? 'Sign In' : 'Create Simulated Account'}
                </button>
              </form>
            </div>

            <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-slate-400" />
                Salted scrypt + JWT + Session Revocation
              </span>
              <span className="font-mono">PIN &gt;= $500: 1234</span>
            </div>
          </div>

          <div className="lg:col-span-6 bg-[#0b1220] text-slate-100 rounded-2xl p-6 shadow-elevated border border-slate-800 flex flex-col justify-between space-y-4">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-emerald-400" />
                  Synthetic Demo Role Switcher
                </h2>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700 font-semibold">
                  5 RBAC ROLES
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                Click any persona to fill credentials, or use <strong className="text-slate-200">Launch</strong> to
                enter directly. Shared test password:{' '}
                <code className="px-1.5 py-0.5 rounded bg-slate-800 text-sky-300 font-mono">FinCoreDemo!2026</code>
              </p>
            </div>

            <div className="space-y-2.5">
              {DEMO_ACCOUNTS.map((acc) => {
                const selected = mode === 'login' && email === acc.email;
                return (
                  <div
                    key={acc.email}
                    className={`rounded-xl p-3 border transition flex items-center justify-between gap-3 ${
                      selected
                        ? 'bg-slate-800/95 border-brand-500 ring-1 ring-brand-500/40'
                        : 'bg-slate-900/80 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setMode('login');
                        setEmail(acc.email);
                        setPassword('FinCoreDemo!2026');
                        setError(null);
                      }}
                      className="flex-1 text-left min-w-0"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-white">{acc.role}</span>
                        <span className={`text-[10px] px-2 py-0.5 rounded border font-semibold ${acc.badge}`}>
                          {acc.email}
                        </span>
                        {selected && <CheckCircle2 className="h-3.5 w-3.5 text-brand-400 shrink-0" />}
                      </div>
                      <p className="text-xs text-slate-400 mt-1 truncate">{acc.desc}</p>
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => {
                        setMode('login');
                        setEmail(acc.email);
                        setPassword('FinCoreDemo!2026');
                        performLogin(acc.email, 'FinCoreDemo!2026');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-brand-600 text-xs font-semibold text-slate-200 hover:text-white border border-slate-700 transition shrink-0"
                    >
                      Launch
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="p-3 rounded-xl bg-slate-900/90 border border-slate-800 text-[11px] text-slate-400 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
              <span>
                Signing in as <strong className="text-slate-200">Support Agent</strong> triggers an MFA challenge —
                verify with sandbox test code <code className="text-sky-300 font-mono">654321</code>.
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
