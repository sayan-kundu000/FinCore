'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  Bell,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  FileSpreadsheet,
  Plus,
  ShieldAlert,
  Wallet as WalletIcon,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/components/Providers';

interface WalletItem {
  walletId: string;
  accountId: string;
  accountNumber: string;
  label: string;
  currency: string;
  status: string;
  balance: string;
  heldBalance: string;
  availableBalance: string;
  simulationLabel: string;
  isDefault?: boolean;
}

interface TxItem {
  id: string;
  reference_code: string;
  type: string;
  status: string;
  amount: string;
  fee_amount: string;
  currency: string;
  description: string;
  created_at: string;
}

function fmtUsd(val: number): string {
  return val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default function DashboardPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [activeTopupAccount, setActiveTopupAccount] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const walletsQuery = useQuery({
    queryKey: ['wallets'],
    enabled: Boolean(user),
    queryFn: () => apiFetch<{ wallets: WalletItem[] }>('/wallets'),
  });

  const txQuery = useQuery({
    queryKey: ['transactions-recent'],
    enabled: Boolean(user),
    queryFn: () => apiFetch<{ transactions: TxItem[] }>('/transfers?limit=8'),
  });

  const invQuery = useQuery({
    queryKey: ['ledger-invariant'],
    enabled: Boolean(user),
    queryFn: () =>
      apiFetch<{
        balanced: boolean;
        totalDebits: string;
        totalCredits: string;
        unbalancedTransactionCount: number;
      }>('/ledger/invariant'),
  });

  const notifQuery = useQuery({
    queryKey: ['notifications'],
    enabled: Boolean(user),
    queryFn: () =>
      apiFetch<{ notifications: Array<{ id: string; channel: string; subject: string; body: string; created_at: string }> }>(
        '/ops/notifications'
      ),
  });

  const topupMut = useMutation({
    mutationFn: (accountId: string) => {
      setActiveTopupAccount(accountId);
      return apiFetch<{ creditedAmount: string; referenceCode: string }>('/wallets/simulated-topup', {
        method: 'POST',
        body: JSON.stringify({ accountId, amount: '500.00', description: 'Dashboard simulated sandbox top-up' }),
      });
    },
    onSuccess: (data) => {
      setBanner({
        type: 'ok',
        text: `Credited $${data.creditedAmount} simulated funds (${data.referenceCode}).`,
      });
      qc.invalidateQueries({ queryKey: ['wallets'] });
      qc.invalidateQueries({ queryKey: ['transactions-recent'] });
      qc.invalidateQueries({ queryKey: ['ledger-invariant'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (err: unknown) => {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Top-up request failed' });
    },
    onSettled: () => {
      setActiveTopupAccount(null);
    },
  });

  const totals = useMemo(() => {
    const list = walletsQuery.data?.wallets ?? [];
    const total = list.reduce((sum, w) => sum + Number(w.balance || 0), 0);
    const available = list.reduce((sum, w) => sum + Number(w.availableBalance || 0), 0);
    const held = list.reduce((sum, w) => sum + Number(w.heldBalance || 0), 0);
    return { total, available, held, count: list.length };
  }, [walletsQuery.data]);

  function copyAccountNumber(accountNumber: string) {
    navigator.clipboard?.writeText(accountNumber);
    setCopiedId(accountNumber);
    setTimeout(() => setCopiedId((prev) => (prev === accountNumber ? null : prev)), 1500);
  }

  return (
    <AppShell title="Financial Overview">
      <div className="space-y-6">
        {banner && (
          <div
            role="status"
            className={`p-3.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 ${
              banner.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            <span>{banner.text}</span>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="text-xs underline opacity-75 hover:opacity-100"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Top KPI Strip */}
        <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-card">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Total Ledger Balance</p>
            {walletsQuery.isLoading ? (
              <div className="h-8 w-32 bg-slate-100 rounded mt-2 skeleton-pulse" />
            ) : (
              <p className="text-2xl font-extrabold text-slate-900 mt-1.5 tabular-nums">${fmtUsd(totals.total)}</p>
            )}
            <p className="text-xs text-slate-500 mt-1">{totals.count} active simulated wallet(s)</p>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-card">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Available to Spend</p>
            {walletsQuery.isLoading ? (
              <div className="h-8 w-32 bg-slate-100 rounded mt-2 skeleton-pulse" />
            ) : (
              <p className="text-2xl font-extrabold text-emerald-700 mt-1.5 tabular-nums">
                ${fmtUsd(totals.available)}
              </p>
            )}
            <p className="text-xs text-slate-500 mt-1">Ready for instant atomic transfer</p>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-card">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Held in Clearing</p>
            {walletsQuery.isLoading ? (
              <div className="h-8 w-24 bg-slate-100 rounded mt-2 skeleton-pulse" />
            ) : (
              <p className="text-2xl font-extrabold text-amber-700 mt-1.5 tabular-nums">${fmtUsd(totals.held)}</p>
            )}
            <p className="text-xs text-slate-500 mt-1">Reserved against unsettled holds</p>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-card flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Ledger Invariant</p>
              {invQuery.data && (
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    invQuery.data.balanced ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  {invQuery.data.balanced ? <CheckCircle2 className="h-3 w-3" /> : <ShieldAlert className="h-3 w-3" />}
                  {invQuery.data.balanced ? 'BALANCED' : 'ALERT'}
                </span>
              )}
            </div>
            {invQuery.isLoading ? (
              <div className="h-10 w-full bg-slate-100 rounded mt-2 skeleton-pulse" />
            ) : invQuery.data ? (
              <div className="mt-2 space-y-0.5 text-xs">
                <p className="font-mono text-slate-800 tabular-nums">Debits: ${invQuery.data.totalDebits}</p>
                <p className="font-mono text-slate-800 tabular-nums">Credits: ${invQuery.data.totalCredits}</p>
              </div>
            ) : (
              <p className="text-xs text-slate-500 mt-2">Unavailable</p>
            )}
          </div>
        </section>

        {/* Quick Actions Bar */}
        <section className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-card flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <WalletIcon className="h-4 w-4 text-brand-600" />
            <span>Quick Banking Actions</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/transfers"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold transition shadow-sm"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              Send Simulated Transfer
            </Link>
            <Link
              href="/payments"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition"
            >
              <CreditCard className="h-3.5 w-3.5" />
              New Payment Intent
            </Link>
            <Link
              href="/statements"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Export Statement
            </Link>
          </div>
        </section>

        {/* Wallets Grid */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">Simulated Wallets &amp; Balances</h2>
            <Link href="/wallets" className="text-xs font-semibold text-brand-600 hover:underline">
              Manage wallets &amp; ledger →
            </Link>
          </div>

          {walletsQuery.isLoading && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="h-48 rounded-2xl bg-white border border-slate-200 skeleton-pulse" />
              <div className="h-48 rounded-2xl bg-white border border-slate-200 skeleton-pulse" />
            </div>
          )}

          {walletsQuery.error && (
            <p role="alert" className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-700">
              {walletsQuery.error.message}
            </p>
          )}

          {!walletsQuery.isLoading && walletsQuery.data?.wallets.length === 0 && (
            <div className="p-6 rounded-2xl bg-white border border-slate-200 text-sm text-slate-600 flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="font-semibold text-slate-900">No personal customer wallets on this profile</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Staff and Admin profiles operate platform controls on Operations &amp; Disputes, or you can create a
                  sandbox test wallet.
                </p>
              </div>
              <div className="flex gap-2">
                <Link
                  href="/wallets"
                  className="px-3.5 py-2 rounded-xl bg-brand-600 text-white text-xs font-semibold hover:bg-brand-700"
                >
                  Open Wallets
                </Link>
                {user?.role !== 'customer' && (
                  <Link
                    href="/ops"
                    className="px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
                  >
                    Operations Console
                  </Link>
                )}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {walletsQuery.data?.wallets.map((w, idx) => {
              const isPrimary = Boolean(w.isDefault) || idx === 0;
              const balNum = Math.max(Number(w.balance), 0);
              const availNum = Math.max(Number(w.availableBalance), 0);
              const availPct = balNum > 0 ? Math.min(100, Math.round((availNum / balNum) * 100)) : 100;
              const isToppingUp = activeTopupAccount === w.accountId;

              return (
                <div
                  key={w.walletId}
                  className={`rounded-2xl p-6 shadow-card border transition space-y-4 ${
                    isPrimary
                      ? 'bg-gradient-to-br from-[#0b1220] via-[#101c33] to-[#0b2559] text-white border-slate-800'
                      : 'bg-white text-slate-900 border-slate-200/90'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span
                        className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold mb-2 ${
                          isPrimary
                            ? 'bg-amber-400/15 text-amber-300 border border-amber-400/25'
                            : 'bg-amber-100 text-amber-900'
                        }`}
                      >
                        {w.simulationLabel}
                      </span>
                      <h3 className={`text-base font-bold ${isPrimary ? 'text-white' : 'text-slate-900'}`}>{w.label}</h3>
                      <div className="flex items-center gap-2 mt-1">
                        <span className={`text-xs font-mono ${isPrimary ? 'text-slate-300' : 'text-slate-500'}`}>
                          {w.accountNumber}
                        </span>
                        <button
                          type="button"
                          onClick={() => copyAccountNumber(w.accountNumber)}
                          aria-label={`Copy ${w.accountNumber}`}
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold transition ${
                            isPrimary
                              ? 'bg-white/10 hover:bg-white/20 text-slate-200'
                              : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                          }`}
                        >
                          {copiedId === w.accountNumber ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-400" /> Copied
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" /> Copy
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                        w.status === 'ACTIVE'
                          ? isPrimary
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                            : 'bg-emerald-100 text-emerald-800'
                          : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {w.status}
                    </span>
                  </div>

                  <div
                    className={`grid grid-cols-3 gap-3 pt-3 border-t ${
                      isPrimary ? 'border-white/10' : 'border-slate-100'
                    }`}
                  >
                    <div>
                      <p className={`text-[11px] ${isPrimary ? 'text-slate-400' : 'text-slate-500'}`}>Available</p>
                      <p className="text-lg font-extrabold tabular-nums mt-0.5">${w.availableBalance}</p>
                    </div>
                    <div>
                      <p className={`text-[11px] ${isPrimary ? 'text-slate-400' : 'text-slate-500'}`}>Held</p>
                      <p
                        className={`text-lg font-semibold tabular-nums mt-0.5 ${
                          isPrimary ? 'text-amber-300' : 'text-amber-700'
                        }`}
                      >
                        ${w.heldBalance}
                      </p>
                    </div>
                    <div>
                      <p className={`text-[11px] ${isPrimary ? 'text-slate-400' : 'text-slate-500'}`}>Ledger Total</p>
                      <p
                        className={`text-lg font-semibold tabular-nums mt-0.5 ${
                          isPrimary ? 'text-slate-200' : 'text-slate-700'
                        }`}
                      >
                        ${w.balance}
                      </p>
                    </div>
                  </div>

                  <div>
                    <div
                      className={`h-1.5 w-full rounded-full overflow-hidden ${
                        isPrimary ? 'bg-white/10' : 'bg-slate-100'
                      }`}
                    >
                      <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${availPct}%` }} />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      disabled={isToppingUp || w.status !== 'ACTIVE'}
                      onClick={() => topupMut.mutate(w.accountId)}
                      className={`inline-flex items-center gap-1.5 text-xs px-3.5 py-2 rounded-xl font-semibold transition disabled:opacity-50 ${
                        isPrimary
                          ? 'bg-white text-slate-900 hover:bg-slate-100'
                          : 'bg-slate-900 hover:bg-slate-800 text-white'
                      }`}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {isToppingUp ? 'Crediting...' : 'Add $500.00 Simulated Credit'}
                    </button>
                    <span className={`text-[11px] font-mono ${isPrimary ? 'text-slate-400' : 'text-slate-400'}`}>
                      {w.currency}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Recent Transactions + Sandbox Notifications */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <section className="lg:col-span-2 bg-white rounded-2xl border border-slate-200/90 p-5 shadow-card">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">Recent Transactions</h2>
                <p className="text-xs text-slate-500">Latest atomic wallet movements and simulated settlements</p>
              </div>
              <Link href="/transfers" className="text-xs font-semibold text-brand-600 hover:underline">
                View all →
              </Link>
            </div>
            {txQuery.isLoading ? (
              <div className="space-y-2.5">
                <div className="h-10 rounded-lg bg-slate-100 skeleton-pulse" />
                <div className="h-10 rounded-lg bg-slate-100 skeleton-pulse" />
                <div className="h-10 rounded-lg bg-slate-100 skeleton-pulse" />
              </div>
            ) : txQuery.data?.transactions.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-xl">
                No transactions recorded yet. Use{' '}
                <Link href="/transfers" className="text-brand-600 font-semibold hover:underline">
                  Transfers
                </Link>{' '}
                to post your first double-entry transaction.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                      <th className="py-2.5 pr-3">Reference</th>
                      <th className="py-2.5 pr-3">Type</th>
                      <th className="py-2.5 pr-3">Status</th>
                      <th className="py-2.5 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {txQuery.data?.transactions.map((t) => (
                      <tr key={t.id} className="hover:bg-slate-50/80">
                        <td className="py-3 pr-3">
                          <p className="font-mono text-xs font-semibold text-slate-900">{t.reference_code}</p>
                          <p className="text-[11px] text-slate-500 truncate max-w-[230px]">{t.description}</p>
                        </td>
                        <td className="py-3 pr-3 text-xs text-slate-600 font-medium">{t.type}</td>
                        <td className="py-3 pr-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                              t.status === 'SETTLED'
                                ? 'bg-emerald-100 text-emerald-800'
                                : t.status === 'FAILED'
                                  ? 'bg-rose-100 text-rose-800'
                                  : t.status === 'REVERSED'
                                    ? 'bg-purple-100 text-purple-800'
                                    : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {t.status}
                          </span>
                        </td>
                        <td className="py-3 text-right font-semibold tabular-nums text-slate-900">
                          ${Number(t.amount).toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-card">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Bell className="h-4 w-4 text-brand-600" />
                Sandbox Inbox
              </h2>
              <span className="text-[11px] text-slate-400">Mocked alerts</span>
            </div>
            {notifQuery.isLoading ? (
              <div className="space-y-2.5">
                <div className="h-16 rounded-xl bg-slate-100 skeleton-pulse" />
                <div className="h-16 rounded-xl bg-slate-100 skeleton-pulse" />
              </div>
            ) : notifQuery.data?.notifications.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center border border-dashed border-slate-200 rounded-xl">
                No sandbox notifications yet.
              </p>
            ) : (
              <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                {notifQuery.data?.notifications.slice(0, 6).map((n) => (
                  <div key={n.id} className="p-3 rounded-xl bg-slate-50/90 border border-slate-200/80 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-block px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 font-semibold text-[10px]">
                        {n.channel}
                      </span>
                      <span className="text-[10px] text-slate-400">
                        {new Date(n.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <p className="font-semibold text-slate-900 mt-1.5">{n.subject}</p>
                    <p className="text-slate-600 mt-0.5 leading-relaxed">{n.body}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </AppShell>
  );
}
