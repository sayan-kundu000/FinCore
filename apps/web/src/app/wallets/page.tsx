'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Plus, Wallet } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/components/Providers';

export default function WalletsPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [label, setLabel] = useState('Project Travel Wallet');
  const [currency, setCurrency] = useState<'USD' | 'EUR' | 'GBP'>('USD');
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [entryFilter, setEntryFilter] = useState<'ALL' | 'DEBIT' | 'CREDIT'>('ALL');
  const [copiedAcc, setCopiedAcc] = useState<string | null>(null);

  const walletsQuery = useQuery({
    queryKey: ['wallets'],
    enabled: Boolean(user),
    queryFn: () =>
      apiFetch<{
        wallets: Array<{
          walletId: string;
          accountId: string;
          accountNumber: string;
          label: string;
          currency: string;
          status: string;
          balance: string;
          availableBalance: string;
          heldBalance: string;
        }>;
      }>('/wallets'),
  });

  const ledgerQuery = useQuery({
    queryKey: ['ledger-entries'],
    enabled: Boolean(user),
    queryFn: () =>
      apiFetch<{
        entries: Array<{
          id: string;
          reference_code: string;
          account_number: string;
          entry_type: 'DEBIT' | 'CREDIT';
          amount: string;
          currency: string;
          running_balance: string;
          description: string;
          created_at: string;
        }>;
      }>('/ledger/entries?limit=50'),
  });

  const createWalletMut = useMutation({
    mutationFn: () =>
      apiFetch('/wallets', {
        method: 'POST',
        body: JSON.stringify({ label, currency }),
      }),
    onSuccess: () => {
      setBanner({ type: 'ok', text: `Created simulated ${currency} wallet "${label}".` });
      qc.invalidateQueries({ queryKey: ['wallets'] });
    },
    onError: (err: unknown) => {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Could not create wallet' });
    },
  });

  const filteredEntries = useMemo(() => {
    const items = ledgerQuery.data?.entries ?? [];
    if (entryFilter === 'ALL') return items;
    return items.filter((e) => e.entry_type === entryFilter);
  }, [ledgerQuery.data, entryFilter]);

  function copyAccount(acc: string) {
    navigator.clipboard?.writeText(acc);
    setCopiedAcc(acc);
    setTimeout(() => setCopiedAcc((prev) => (prev === acc ? null : prev)), 1500);
  }

  return (
    <AppShell title="Wallets & Immutable Double-Entry Ledger">
      <div className="space-y-6">
        <section className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">Create Additional Simulated Wallet</h2>
              <p className="text-xs text-slate-500">Provision isolated multi-currency virtual sub-ledgers</p>
            </div>
          </div>
          {banner && (
            <div
              role="status"
              className={`mb-4 p-3 rounded-xl border text-xs font-medium ${banner.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
            >
              {banner.text}
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setBanner(null);
              createWalletMut.mutate();
            }}
            className="flex flex-wrap gap-3 items-end"
          >
            <div className="flex-1 min-w-[220px]">
              <label htmlFor="wallet-label" className="block text-xs font-semibold text-slate-700 mb-1">
                Wallet Label
              </label>
              <input
                id="wallet-label"
                required
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:border-brand-500"
              />
            </div>
            <div>
              <label htmlFor="wallet-currency" className="block text-xs font-semibold text-slate-700 mb-1">
                Currency
              </label>
              <select
                id="wallet-currency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value as 'USD' | 'EUR' | 'GBP')}
                className="px-3.5 py-2 rounded-xl border border-slate-300 text-sm bg-white focus:border-brand-500"
              >
                <option value="USD">USD — US Dollar</option>
                <option value="EUR">EUR — Euro</option>
                <option value="GBP">GBP — British Pound</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={createWalletMut.isPending}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-sm font-semibold transition shadow-xs"
            >
              <Plus className="h-4 w-4" />
              {createWalletMut.isPending ? 'Creating...' : 'Create Wallet'}
            </button>
          </form>
        </section>

        <section className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-card">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-bold text-slate-900">Wallet Accounts</h2>
            <span className="text-xs text-slate-500">{walletsQuery.data?.wallets.length ?? 0} account(s)</span>
          </div>

          {walletsQuery.isLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="h-24 rounded-xl bg-slate-100 skeleton-pulse" />
              <div className="h-24 rounded-xl bg-slate-100 skeleton-pulse" />
            </div>
          ) : walletsQuery.data?.wallets.length === 0 ? (
            <div className="p-6 rounded-xl border border-dashed border-slate-200 text-center text-sm text-slate-600">
              No personal wallets exist for this role. Create a simulated wallet above or{' '}
              <Link href="/login" className="text-brand-600 font-semibold hover:underline">
                switch to Customer Alice
              </Link>
              .
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {walletsQuery.data?.wallets.map((w) => (
                <div
                  key={w.walletId}
                  className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-white hover:shadow-xs transition space-y-2.5"
                >
                  <div className="flex justify-between items-start gap-2">
                    <div className="flex items-center gap-2">
                      <div className="p-2 rounded-lg bg-brand-50 text-brand-600">
                        <Wallet className="h-4 w-4" />
                      </div>
                      <div>
                        <p className="font-bold text-slate-900 text-sm">{w.label}</p>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="text-xs font-mono text-slate-600">{w.accountNumber}</span>
                          <button
                            type="button"
                            onClick={() => copyAccount(w.accountNumber)}
                            className="p-1 rounded hover:bg-slate-200 text-slate-500"
                            aria-label={`Copy ${w.accountNumber}`}
                          >
                            {copiedAcc === w.accountNumber ? (
                              <Check className="h-3 w-3 text-emerald-600" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${w.status === 'ACTIVE' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                        }`}
                    >
                      {w.status}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 text-xs">
                    <span>
                      Available:{' '}
                      <strong className="text-sm text-slate-900 tabular-nums">
                        {w.currency} {w.availableBalance}
                      </strong>
                    </span>
                    <span className="text-slate-500 tabular-nums">
                      Held: {w.heldBalance} · Total: {w.balance}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">Immutable Double-Entry Ledger Lines</h2>
              <p className="text-xs text-slate-500">Append-only postings protected by PostgreSQL triggers</p>
            </div>
            <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-semibold">
              {(['ALL', 'DEBIT', 'CREDIT'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setEntryFilter(tab)}
                  className={`px-3 py-1 rounded-lg transition ${entryFilter === tab ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>

          {ledgerQuery.isLoading ? (
            <div className="space-y-2">
              <div className="h-9 bg-slate-100 rounded skeleton-pulse" />
              <div className="h-9 bg-slate-100 rounded skeleton-pulse" />
              <div className="h-9 bg-slate-100 rounded skeleton-pulse" />
            </div>
          ) : filteredEntries.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center border border-dashed border-slate-200 rounded-xl">
              No matching ledger entries found.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="py-2.5 pr-3">Reference</th>
                    <th className="py-2.5 pr-3">Account</th>
                    <th className="py-2.5 pr-3">Entry</th>
                    <th className="py-2.5 pr-3 text-right">Amount</th>
                    <th className="py-2.5 pr-3 text-right">Running Bal</th>
                    <th className="py-2.5">Description</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredEntries.map((e) => (
                    <tr key={e.id} className="hover:bg-slate-50/80">
                      <td className="py-2.5 pr-3 font-mono font-semibold text-slate-900">{e.reference_code}</td>
                      <td className="py-2.5 pr-3 font-mono text-slate-600">{e.account_number}</td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`px-2 py-0.5 rounded-md font-bold text-[10px] ${e.entry_type === 'CREDIT' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                            }`}
                        >
                          {e.entry_type}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono font-semibold tabular-nums">
                        ${Number(e.amount).toFixed(2)}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-700">
                        ${Number(e.running_balance).toFixed(2)}
                      </td>
                      <td className="py-2.5 text-slate-600">{e.description}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
