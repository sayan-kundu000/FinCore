'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/components/Providers';

export default function WalletsPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [label, setLabel] = useState('Project Travel Wallet');
  const [currency, setCurrency] = useState<'USD' | 'EUR' | 'GBP'>('USD');
  const [msg, setMsg] = useState<string | null>(null);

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
      }>('/ledger/entries?limit=30'),
  });

  const createWalletMut = useMutation({
    mutationFn: () =>
      apiFetch('/wallets', {
        method: 'POST',
        body: JSON.stringify({ label, currency }),
      }),
    onSuccess: () => {
      setMsg('New simulated wallet created.');
      qc.invalidateQueries({ queryKey: ['wallets'] });
    },
  });

  return (
    <AppShell title="Wallets & Immutable Double-Entry Ledger">
      <div className="space-y-6">
        <section className="bg-white rounded-xl border border-slate-200 p-5">
          <h2 className="text-base font-bold text-slate-900 mb-3">Create Additional Simulated Wallet</h2>
          {msg && <p className="mb-3 text-xs text-emerald-700 font-medium">{msg}</p>}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createWalletMut.mutate();
            }}
            className="flex flex-wrap gap-3 items-end"
          >
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Wallet Label</label>
              <input
                required
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-300 text-sm w-64"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Currency</label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as 'USD' | 'EUR' | 'GBP')}
                className="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value="USD">USD</option>
                <option value="EUR">EUR</option>
                <option value="GBP">GBP</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={createWalletMut.isPending}
              className="px-4 py-2 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold"
            >
              Create Wallet
            </button>
          </form>
        </section>

        <section className="bg-white rounded-xl border border-slate-200 p-5">
          <h2 className="text-base font-bold text-slate-900 mb-3">Wallet Accounts</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {walletsQuery.data?.wallets.map((w) => (
              <div key={w.walletId} className="p-4 rounded-lg border border-slate-200 bg-slate-50">
                <div className="flex justify-between items-center">
                  <span className="font-bold text-slate-900">{w.label}</span>
                  <span className="text-xs font-mono text-slate-600">{w.accountNumber}</span>
                </div>
                <p className="text-sm mt-2">
                  Available: <strong>{w.currency} {w.availableBalance}</strong> · Held: {w.heldBalance}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white rounded-xl border border-slate-200 p-5">
          <h2 className="text-base font-bold text-slate-900 mb-3">Immutable Double-Entry Ledger Lines</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3">Reference</th>
                  <th className="py-2 pr-3">Account</th>
                  <th className="py-2 pr-3">Entry</th>
                  <th className="py-2 pr-3 text-right">Amount</th>
                  <th className="py-2 pr-3 text-right">Running Bal</th>
                  <th className="py-2">Description</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ledgerQuery.data?.entries.map((e) => (
                  <tr key={e.id}>
                    <td className="py-2 pr-3 font-mono">{e.reference_code}</td>
                    <td className="py-2 pr-3 font-mono">{e.account_number}</td>
                    <td className="py-2 pr-3">
                      <span
                        className={`px-1.5 py-0.5 rounded font-bold ${
                          e.entry_type === 'CREDIT' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {e.entry_type}
                      </span>
                    </td>
                    <td className="py-2 pr-3 text-right font-mono">${Number(e.amount).toFixed(2)}</td>
                    <td className="py-2 pr-3 text-right font-mono">${Number(e.running_balance).toFixed(2)}</td>
                    <td className="py-2 text-slate-600">{e.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
