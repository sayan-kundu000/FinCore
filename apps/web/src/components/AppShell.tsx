'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  ArrowLeftRight,
  CreditCard,
  FileSpreadsheet,
  LayoutDashboard,
  Lock,
  LogOut,
  ShieldAlert,
  Users,
  Wallet,
} from 'lucide-react';
import { useAuth } from './Providers';
import { apiFetch } from '@/lib/api';

const NAV_ITEMS = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, staffOnly: false },
  { href: '/wallets', label: 'Wallets & Ledger', icon: Wallet, staffOnly: false },
  { href: '/beneficiaries', label: 'Beneficiaries', icon: Users, staffOnly: false },
  { href: '/transfers', label: 'Transfers', icon: ArrowLeftRight, staffOnly: false },
  { href: '/payments', label: 'Payments & Webhooks', icon: CreditCard, staffOnly: false },
  { href: '/disputes', label: 'Disputes & Refunds', icon: ShieldAlert, staffOnly: false },
  { href: '/statements', label: 'Statements', icon: FileSpreadsheet, staffOnly: false },
  { href: '/ops', label: 'Operations & Risk', icon: Activity, staffOnly: true },
];

export function AppShell({ children, title }: { children: React.ReactNode; title: string }) {
  const { user, logout, mfaRequired, markMfaVerified } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [mfaCode, setMfaCode] = useState('654321');
  const [mfaErr, setMfaErr] = useState<string | null>(null);

  const isStaff = user && user.role !== 'customer';

  async function handleVerifyMfa(e: React.FormEvent) {
    e.preventDefault();
    setMfaErr(null);
    try {
      await apiFetch('/auth/mfa/verify', {
        method: 'POST',
        body: JSON.stringify({ code: mfaCode }),
      });
      markMfaVerified();
    } catch (err) {
      setMfaErr(err instanceof Error ? err.message : 'MFA verification failed');
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <div
        role="status"
        className="bg-amber-500 text-slate-950 text-xs font-semibold tracking-wide text-center py-1.5 px-4 border-b border-amber-600"
      >
        SIMULATED ENVIRONMENT — ALL BALANCES, TRANSFERS & PAYMENT INTENTS ARE VIRTUAL SANDBOX DATA. DO NOT USE REAL BANKING CREDENTIALS.
      </div>

      <div className="flex flex-1 flex-col md:flex-row">
        <aside className="w-full md:w-64 bg-slate-900 text-slate-100 flex flex-col justify-between shrink-0">
          <div>
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <Link href="/" className="text-lg font-bold tracking-tight text-white flex items-center gap-2">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-brand-500 text-xs font-extrabold">
                  FC
                </span>
                FinCore
              </Link>
              <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-semibold">
                SANDBOX
              </span>
            </div>

            <nav aria-label="Main navigation" className="p-3 space-y-1">
              {NAV_ITEMS.filter((item) => !item.staffOnly || isStaff).map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                      active
                        ? 'bg-brand-600 text-white shadow-sm'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="p-4 border-t border-slate-800 text-xs space-y-2">
            {user ? (
              <>
                <div>
                  <p className="font-semibold text-white truncate">{user.fullName}</p>
                  <p className="text-slate-400 truncate">{user.email}</p>
                  <span className="inline-block mt-1 px-2 py-0.5 rounded bg-slate-800 text-sky-300 uppercase tracking-wider text-[10px] font-semibold">
                    {user.role.replace('_', ' ')}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await logout();
                    router.push('/login');
                  }}
                  className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium transition-colors"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign Out
                </button>
              </>
            ) : (
              <Link
                href="/login"
                className="block w-full text-center px-3 py-2 rounded-lg bg-brand-600 hover:bg-brand-500 text-white font-medium"
              >
                Sign In
              </Link>
            )}
          </div>
        </aside>

        <main className="flex-1 p-5 md:p-8 max-w-7xl w-full mx-auto">
          <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
              <p className="text-xs text-slate-500">
                Double-entry ledger verified · Simulated USD Sandbox
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <a
                href="http://localhost:4000/api/docs"
                target="_blank"
                rel="noreferrer"
                className="px-3 py-1.5 rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 font-medium"
              >
                Swagger API Docs
              </a>
              <a
                href="http://localhost:8000/docs"
                target="_blank"
                rel="noreferrer"
                className="px-3 py-1.5 rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 font-medium"
              >
                FastAPI Analytics Docs
              </a>
            </div>
          </header>

          {mfaRequired && user && (
            <div className="mb-6 p-4 rounded-xl bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <Lock className="h-5 w-5 text-amber-700" />
                <div>
                  <p className="text-sm font-semibold text-amber-900">MFA Verification Pending</p>
                  <p className="text-xs text-amber-800">
                    Enter your 6-digit TOTP code (or sandbox test code <code className="font-mono font-bold">654321</code>).
                  </p>
                </div>
              </div>
              <form onSubmit={handleVerifyMfa} className="flex items-center gap-2">
                <input
                  type="text"
                  aria-label="MFA verification code"
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  className="px-3 py-1.5 text-sm border border-amber-300 rounded-md bg-white w-28 font-mono"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 text-sm font-medium bg-amber-600 hover:bg-amber-700 text-white rounded-md"
                >
                  Verify MFA
                </button>
                {mfaErr && <span className="text-xs text-red-700">{mfaErr}</span>}
              </form>
            </div>
          )}

          {!user ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
              <p className="text-slate-700 mb-4">Please sign in to access your FinCore simulated workspace.</p>
              <Link
                href="/login"
                className="inline-flex items-center px-4 py-2 rounded-lg bg-brand-600 text-white font-medium hover:bg-brand-700"
              >
                Go to Sign In
              </Link>
            </div>
          ) : (
            children
          )}
        </main>
      </div>
    </div>
  );
}
