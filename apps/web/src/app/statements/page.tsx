'use client';

import React, { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/components/Providers';

export default function StatementsPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [accountId, setAccountId] = useState('');
  const [calcEngine, setCalcEngine] = useState<string | null>(null);

  const walletsQuery = useQuery({
    queryKey: ['wallets'],
    enabled: Boolean(user),
    queryFn: () => apiFetch<{ wallets: Array<{ accountId: string; label: string }> }>('/wallets'),
  });

  const statementsQuery = useQuery({
    queryKey: ['statements'],
    enabled: Boolean(user),
    queryFn: () =>
      apiFetch<{
        statements: Array<{
          id: string;
          account_number: string;
          opening_balance: string;
          total_credits: string;
          total_debits: string;
          total_fees: string;
          interest_earned: string;
          closing_balance: string;
          entry_count: number;
          checksum: string;
          created_at: string;
        }>;
      }>('/statements'),
  });

  useEffect(() => {
    if (!accountId && walletsQuery.data?.wallets[0]) {
      setAccountId(walletsQuery.data.wallets[0].accountId);
    }
  }, [walletsQuery.data, accountId]);

  const genMut = useMutation({
    mutationFn: () =>
      apiFetch<{ calculationEngine: string }>('/statements/generate', {
        method: 'POST',
        body: JSON.stringify({ accountId }),
      }),
    onSuccess: (res) => {
      setCalcEngine(res.calculationEngine);
      qc.invalidateQueries({ queryKey: ['statements'] });
    },
  });

  async function downloadCsv(stmtId: string) {
    const csv = await apiFetch<string>(`/statements/${stmtId}/export?format=csv`);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fincore-statement-${stmtId}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <AppShell title="Financial Statements & Decimal Reports">
      <div className="space-y-6">
        <section className="bg-white rounded-xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
            >
              {walletsQuery.data?.wallets.map((w) => (
                <option key={w.accountId} value={w.accountId}>
                  {w.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!accountId || genMut.isPending}
              onClick={() => genMut.mutate()}
              className="px-4 py-2 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold"
            >
              Generate 30-Day Statement
            </button>
          </div>
          {calcEngine && (
            <span className="text-xs px-2.5 py-1 rounded bg-emerald-100 text-emerald-800 font-semibold">
              Calculated via {calcEngine}
            </span>
          )}
        </section>

        <section className="bg-white rounded-xl border border-slate-200 p-5">
          <h2 className="text-base font-bold text-slate-900 mb-3">Generated Statements</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3">Account</th>
                  <th className="py-2 pr-3 text-right">Opening</th>
                  <th className="py-2 pr-3 text-right">Credits</th>
                  <th className="py-2 pr-3 text-right">Debits</th>
                  <th className="py-2 pr-3 text-right">Interest (Sim)</th>
                  <th className="py-2 pr-3 text-right">Closing</th>
                  <th className="py-2">Export</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {statementsQuery.data?.statements.map((s) => (
                  <tr key={s.id}>
                    <td className="py-2.5 pr-3 font-mono">{s.account_number}</td>
                    <td className="py-2.5 pr-3 text-right">${Number(s.opening_balance).toFixed(2)}</td>
                    <td className="py-2.5 pr-3 text-right text-emerald-700">+${Number(s.total_credits).toFixed(2)}</td>
                    <td className="py-2.5 pr-3 text-right text-rose-700">-${Number(s.total_debits).toFixed(2)}</td>
                    <td className="py-2.5 pr-3 text-right">${Number(s.interest_earned).toFixed(2)}</td>
                    <td className="py-2.5 pr-3 text-right font-bold">${Number(s.closing_balance).toFixed(2)}</td>
                    <td className="py-2.5">
                      <button
                        type="button"
                        onClick={() => downloadCsv(s.id)}
                        className="px-2.5 py-1 rounded border border-slate-300 hover:bg-slate-100 font-semibold"
                      >
                        Download CSV
                      </button>
                    </td>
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
