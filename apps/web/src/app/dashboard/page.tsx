'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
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

export default function DashboardPage() {
  const { user } = useAuth();
  const qc = useQueryClient();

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
    mutationFn: (accountId: string) =>
      apiFetch('/wallets/simulated-topup', {
        method: 'POST',
        body: JSON.stringify({ accountId, amount: '500.00', description: 'Dashboard simulated sandbox top-up' }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['wallets'] });
      qc.invalidateQueries({ queryKey: ['transactions-recent'] });
      qc.invalidateQueries({ queryKey: ['ledger-invariant'] });
    },
  });

  return (
    <AppShell title="Financial Overview">
      <div className="space-y-6">
        {/* Global Ledger Invariant Status Banner */}
        <section className="p-4 rounded-xl bg-white border border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              PostgreSQL Double-Entry Invariant Monitor
            </p>
            {invQuery.isLoading ? (
              <p className="text-sm text-slate-500">Checking ledger invariant...</p>
            ) : invQuery.data ? (
              <p className="text-sm font-medium text-slate-800 mt-0.5">
                Status:{' '}
                <span className={invQuery.data.balanced ? 'text-emerald-600 font-bold' : 'text-red-600 font-bold'}>
                  {invQuery.data.balanced ? 'BALANCED (SUM DEBITS == SUM CREDITS)' : 'UNBALANCED ALERT'}
                </span>{' '}
                · Total Debits ${invQuery.data.totalDebits} · Total Credits ${invQuery.data.totalCredits}
              </p>
            ) : null}
          </div>
          <div className="flex gap-2">
            <Link
              href="/transfers"
              className="px-4 py-2 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold"
            >
              Send Simulated Transfer
            </Link>
          </div>
        </section>

        {/* Wallets Grid */}
        <section>
          <h2 className="text-base font-bold text-slate-900 mb-3">Simulated Wallets &amp; Balances</h2>
          {walletsQuery.isLoading && <p className="text-sm text-slate-500">Loading simulated wallets...</p>}
          {walletsQuery.error && (
            <p role="alert" className="text-sm text-red-600">
              {walletsQuery.error.message}
            </p>
          )}
          {!walletsQuery.isLoading && walletsQuery.data?.wallets.length === 0 && (
            <div className="p-6 rounded-xl bg-white border border-slate-200 text-sm text-slate-600">
              No customer wallets found for this staff/admin profile. Switch to Customer Alice or create a wallet on the{' '}
              <Link href="/wallets" className="text-brand-600 underline">
                Wallets page
              </Link>
              .
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {walletsQuery.data?.wallets.map((w) => (
              <div key={w.walletId} className="p-5 rounded-xl bg-white border border-slate-200 shadow-sm space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="inline-block px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold mb-1">
                      {w.simulationLabel}
                    </span>
                    <h3 className="font-bold text-slate-900">{w.label}</h3>
                    <p className="text-xs font-mono text-slate-500">{w.accountNumber}</p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-xs font-semibold ${
                      w.status === 'ACTIVE' ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'
                    }`}
                  >
                    {w.status}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-sm">
                  <div>
                    <p className="text-xs text-slate-500">Available</p>
                    <p className="text-lg font-extrabold text-slate-900">${w.availableBalance}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Held</p>
                    <p className="text-lg font-semibold text-amber-700">${w.heldBalance}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Ledger Total</p>
                    <p className="text-lg font-semibold text-slate-700">${w.balance}</p>
                  </div>
                </div>
                <div className="pt-1">
                  <button
                    type="button"
                    disabled={topupMut.isPending}
                    onClick={() => topupMut.mutate(w.accountId)}
                    className="text-xs px-3 py-1.5 rounded-md bg-slate-900 hover:bg-slate-800 text-white font-medium"
                  >
                    + Add $500.00 Simulated Credit
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Recent Transactions + Sandbox Notifications */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <section className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-slate-900">Recent Transactions</h2>
              <Link href="/transfers" className="text-xs font-semibold text-brand-600 hover:underline">
                View all
              </Link>
            </div>
            {txQuery.isLoading ? (
              <p className="text-sm text-slate-500">Loading transactions...</p>
            ) : txQuery.data?.transactions.length === 0 ? (
              <p className="text-sm text-slate-500">No transactions recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs text-slate-500">
                      <th className="py-2 pr-3">Reference</th>
                      <th className="py-2 pr-3">Type</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {txQuery.data?.transactions.map((t) => (
                      <tr key={t.id}>
                        <td className="py-2.5 pr-3 font-mono text-xs">{t.reference_code}</td>
                        <td className="py-2.5 pr-3 text-xs">{t.type}</td>
                        <td className="py-2.5 pr-3">
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                              t.status === 'SETTLED'
                                ? 'bg-emerald-100 text-emerald-800'
                                : t.status === 'FAILED'
                                  ? 'bg-red-100 text-red-800'
                                  : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {t.status}
                          </span>
                        </td>
                        <td className="py-2.5 text-right font-semibold">${Number(t.amount).toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="bg-white rounded-xl border border-slate-200 p-5">
            <h2 className="text-base font-bold text-slate-900 mb-3">Email/SMS Sandbox Inbox</h2>
            {notifQuery.isLoading ? (
              <p className="text-sm text-slate-500">Loading sandbox notifications...</p>
            ) : notifQuery.data?.notifications.length === 0 ? (
              <p className="text-sm text-slate-500">No sandbox notifications yet.</p>
            ) : (
              <div className="space-y-2.5 max-h-80 overflow-y-auto">
                {notifQuery.data?.notifications.slice(0, 6).map((n) => (
                  <div key={n.id} className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                    <span className="inline-block px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 font-semibold text-[10px]">
                      {n.channel}
                    </span>
                    <p className="font-semibold text-slate-900 mt-1">{n.subject}</p>
                    <p className="text-slate-600 mt-0.5">{n.body}</p>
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
