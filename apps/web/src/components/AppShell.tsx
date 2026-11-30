'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  ArrowLeftRight,
  ArrowUpRight,
  CreditCard,
  FileSpreadsheet,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  ShieldAlert,
  ShieldCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from './Providers';
import { apiFetch } from '@/lib/api';

const CUSTOMER_NAV = [
  { href: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  { href: '/wallets', label: 'Wallets & Ledger', icon: Wallet },
  { href: '/beneficiaries', label: 'Beneficiaries', icon: Users },
  { href: '/transfers', label: 'Transfers', icon: ArrowLeftRight },
  { href: '/payments', label: 'Payments & Webhooks', icon: CreditCard },
  { href: '/disputes', label: 'Disputes & Refunds', icon: ShieldAlert },
  { href: '/statements', label: 'Statements', icon: FileSpreadsheet },
];

const OPS_NAV = [{ href: '/ops', label: 'Operations & Risk', icon: Activity }];

const ROLE_STYLES: Record<string, string> = {
  customer: 'bg-sky-500/15 text-sky-300 border-sky-400/25',
  support_agent: 'bg-violet-500/15 text-violet-300 border-violet-400/25',
  operations_analyst: 'bg-amber-500/15 text-amber-300 border-amber-400/25',
  finance_admin: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/25',
  platform_admin: 'bg-rose-500/15 text-rose-300 border-rose-400/25',
};

export function AppShell({
  children,
  title,
  subtitle = 'Double-entry ledger verified · Simulated USD Sandbox',
}: {
  children: React.ReactNode;
  title: string;
  subtitle?: string;
}) {
  const { user, loading, logout, mfaRequired, markMfaVerified } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [mfaCode, setMfaCode] = useState('654321');
  const [mfaErr, setMfaErr] = useState<string | null>(null);
  const [mfaSubmitting, setMfaSubmitting] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isStaff = Boolean(user && user.role !== 'customer');

  async function handleVerifyMfa(e: React.FormEvent) {
    e.preventDefault();
    setMfaErr(null);
    setMfaSubmitting(true);
    try {
      await apiFetch('/auth/mfa/verify', {
        method: 'POST',
        body: JSON.stringify({ code: mfaCode }),
      });
      markMfaVerified();
    } catch (err) {
      setMfaErr(err instanceof Error ? err.message : 'MFA verification failed');
    } finally {
      setMfaSubmitting(false);
    }
  }

  const sidebarContent = (
    <div className="flex flex-col h-full justify-between bg-[#0b1220] text-slate-100">
      <div>
        <div className="px-5 py-4 border-b border-slate-800/80 flex items-center justify-between">
          <Link
            href="/"
            onClick={() => setMobileMenuOpen(false)}
            className="text-base font-bold tracking-tight text-white flex items-center gap-2.5"
          >
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-brand-500 to-emerald-500 text-xs font-extrabold shadow-sm">
              FC
            </span>
            <span>FinCore</span>
          </Link>
          <div className="flex items-center gap-2">
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-semibold tracking-wider">
              SANDBOX
            </span>
            <button
              type="button"
              aria-label="Close navigation menu"
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <nav aria-label="Main navigation" className="p-3 space-y-5">
          <div>
            <p className="px-3 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Banking &amp; Ledger
            </p>
            <div className="space-y-1">
              {CUSTOMER_NAV.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-all ${
                      active
                        ? 'bg-brand-600 text-white shadow-sm ring-1 ring-white/10'
                        : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                    }`}
                  >
                    <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-white' : 'text-slate-400'}`} />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>

          {isStaff && (
            <div>
              <p className="px-3 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Governance &amp; Ops
              </p>
              <div className="space-y-1">
                {OPS_NAV.map((item) => {
                  const Icon = item.icon;
                  const active = pathname === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileMenuOpen(false)}
                      className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-all ${
                        active
                          ? 'bg-brand-600 text-white shadow-sm ring-1 ring-white/10'
                          : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                      }`}
                    >
                      <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-white' : 'text-slate-400'}`} />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          )}
        </nav>
      </div>

      <div className="p-4 border-t border-slate-800/80 space-y-3 bg-[#090f1c]">
        {user ? (
          <>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-white truncate">{user.fullName}</p>
                {user.mfaEnabled && (
                  <span
                    title={mfaRequired ? 'MFA verification pending' : 'MFA active'}
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                      mfaRequired ? 'bg-amber-500/20 text-amber-300' : 'bg-emerald-500/20 text-emerald-300'
                    }`}
                  >
                    <ShieldCheck className="h-3 w-3" />
                    MFA
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400 truncate">{user.email}</p>
              <span
                className={`inline-block px-2 py-0.5 rounded-md border uppercase tracking-wider text-[10px] font-semibold ${
                  ROLE_STYLES[user.role] ?? ROLE_STYLES.customer
                }`}
              >
                {user.role.replace(/_/g, ' ')}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Link
                href="/login"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center justify-center px-2.5 py-2 rounded-lg bg-slate-800/90 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors"
              >
                Switch Role
              </Link>
              <button
                type="button"
                onClick={async () => {
                  await logout();
                  setMobileMenuOpen(false);
                  router.push('/login');
                }}
                className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-slate-800/90 hover:bg-rose-950/80 hover:text-rose-200 text-slate-200 text-xs font-medium transition-colors"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </div>
          </>
        ) : (
          <Link
            href="/login"
            onClick={() => setMobileMenuOpen(false)}
            className="block w-full text-center px-3 py-2 rounded-lg bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold transition-colors"
          >
            Sign In / Switch Roles
          </Link>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#f4f6fb]">
      {/* Subtle Top Disclosure Bar */}
      <div
        role="status"
        className="bg-[#090f1c] text-slate-300 text-[11px] font-medium py-1.5 px-4 border-b border-slate-800 flex items-center justify-center gap-2 text-center"
      >
        <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-400/15 text-amber-300 border border-amber-400/30 font-bold tracking-wide text-[10px]">
          SIMULATED ENVIRONMENT
        </span>
        <span className="hidden sm:inline">
          All balances, transfers &amp; payment intents are virtual sandbox data. Never enter real banking credentials.
        </span>
        <span className="sm:hidden">Virtual sandbox funds only — no real money.</span>
      </div>

      {/* Mobile Compact Header */}
      <div className="lg:hidden sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200 px-4 py-2.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            aria-label="Open navigation menu"
            onClick={() => setMobileMenuOpen(true)}
            className="p-2 -ml-1 rounded-lg text-slate-700 hover:bg-slate-100"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="text-sm font-bold text-slate-900 truncate">{title}</span>
        </div>
        {user ? (
          <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold shrink-0">
            {user.role.replace(/_/g, ' ')}
          </span>
        ) : (
          <Link href="/login" className="text-xs font-semibold text-brand-600 shrink-0">
            Sign In
          </Link>
        )}
      </div>

      {/* Mobile Slide-Over Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] h-full shadow-2xl z-10">{sidebarContent}</aside>
        </div>
      )}

      <div className="flex flex-1">
        {/* Desktop Persistent Sidebar */}
        <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">{sidebarContent}</aside>

        <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <header className="mb-6 flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200/80">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
              <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <a
                href="http://localhost:4000/api/docs"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-300 font-medium shadow-sm transition"
              >
                Swagger API <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" />
              </a>
              <a
                href="http://127.0.0.1:8000/docs"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-300 font-medium shadow-sm transition"
              >
                FastAPI Docs <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" />
              </a>
            </div>
          </header>

          {mfaRequired && user && (
            <div className="mb-6 p-4 rounded-xl bg-amber-50 border border-amber-200 shadow-sm flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start sm:items-center gap-3">
                <div className="p-2 rounded-lg bg-amber-100 text-amber-800 shrink-0">
                  <Lock className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-amber-950">MFA Verification Pending</p>
                  <p className="text-xs text-amber-800 mt-0.5">
                    Enter your 6-digit TOTP code (or simulated non-prod test code{' '}
                    <code className="px-1.5 py-0.5 rounded bg-amber-100 font-mono font-bold">654321</code>) to unlock
                    protected operations.
                  </p>
                </div>
              </div>
              <form onSubmit={handleVerifyMfa} className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  aria-label="MFA verification code"
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  className="px-3 py-1.5 text-sm border border-amber-300 rounded-lg bg-white w-28 font-mono focus:border-brand-500"
                />
                <button
                  type="submit"
                  disabled={mfaSubmitting}
                  className="px-3.5 py-1.5 text-sm font-semibold bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white rounded-lg transition"
                >
                  {mfaSubmitting ? 'Verifying...' : 'Verify MFA'}
                </button>
                {mfaErr && <span className="text-xs font-medium text-rose-700">{mfaErr}</span>}
              </form>
            </div>
          )}

          {loading ? (
            <div className="space-y-4">
              <div className="h-24 rounded-xl bg-white border border-slate-200 p-5 skeleton-pulse" />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="h-40 rounded-xl bg-white border border-slate-200 p-5 skeleton-pulse" />
                <div className="h-40 rounded-xl bg-white border border-slate-200 p-5 skeleton-pulse" />
              </div>
            </div>
          ) : !user ? (
            <div className="bg-white border border-slate-200 rounded-2xl shadow-card p-10 text-center max-w-lg mx-auto mt-6">
              <div className="mx-auto mb-4 h-12 w-12 rounded-xl bg-brand-50 text-brand-600 flex items-center justify-center">
                <Lock className="h-6 w-6" />
              </div>
              <h2 className="text-lg font-bold text-slate-900">Sign in to access your FinCore workspace</h2>
              <p className="text-sm text-slate-600 mt-1.5 mb-6">
                Choose a pre-seeded synthetic customer, support agent, operations analyst, finance admin, or platform
                admin account to explore this module.
              </p>
              <Link
                href="/login"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-brand-600 text-white text-sm font-semibold hover:bg-brand-700 transition shadow-sm"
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
