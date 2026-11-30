'use client';

import React, { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Download, FileSpreadsheet } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/components/Providers';

export default function StatementsPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [accountId, setAccountId] = useState('');
  const [calcEngine, setCalcEngine] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [copiedHash, setCopiedHash] = useState<string | null>(null);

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
      setFeedback({ type: 'ok', text: `30-day statement generated via ${res.calculationEngine}.` });
      qc.invalidateQueries({ queryKey: ['statements'] });
    },
    onError: (err: unknown) => {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Statement generation failed' });
    },
  });

  async function downloadCsv(stmtId: string) {
    setDownloadingId(stmtId);
    setFeedback(null);
    try {
      const csv = await apiFetch<string>(`/statements/${stmtId}/export?format=csv`);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `fincore-statement-${stmtId}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to export CSV' });
    } finally {
      setDownloadingId(null);
    }
  }

  function copyChecksum(checksum: string) {
    navigator.clipboard?.writeText(checksum);
    setCopiedHash(checksum);
    setTimeout(() => setCopiedHash((prev) => (prev === checksum ? null : prev)), 1500);
  }

  return (
    <AppShell title="Financial Statements & Decimal Reports">
      <div className="space-y-6">
        {feedback && (
          <div
            role="status"
            className={`p-3.5 rounded-xl border text-xs font-medium ${feedback.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
          >
            {feedback.text}
          </div>
        )}

        <section className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-card flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor="stmt-acc" className="block text-xs font-semibold text-slate-700 mb-1">
                Target Wallet Account
              </label>
              <select
                id="stmt-acc"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="px-3.5 py-2 rounded-xl border border-slate-300 text-sm bg-white min-w-[240px] focus:border-brand-500"
              >
                {walletsQuery.data?.wallets.map((w) => (
                  <option key={w.accountId} value={w.accountId}>
                    {w.label}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              disabled={!accountId || genMut.isPending}
              onClick={() => genMut.mutate()}
              className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-sm font-semibold transition shadow-xs"
            >
              {genMut.isPending ? 'Generating...' : 'Generate 30-Day Statement'}
            </button>
          </div>
          {calcEngine && (
            <span className="text-xs px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 font-semibold">
              Engine: {calcEngine}
            </span>
          )}
        </section>

        <section className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-card">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-brand-600" />
              Generated Statements
            </h2>
            <span className="text-xs text-slate-500">{statementsQuery.data?.statements.length ?? 0} report(s)</span>
          </div>

          {statementsQuery.isLoading ? (
            <div className="space-y-2.5">
              <div className="h-10 bg-slate-100 rounded-xl skeleton-pulse" />
              <div className="h-10 bg-slate-100 rounded-xl skeleton-pulse" />
            </div>
          ) : statementsQuery.data?.statements.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center border border-dashed border-slate-200 rounded-xl">
              No statements generated yet. Select a wallet and click Generate 30-Day Statement.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="py-2.5 pr-3">Account</th>
                    <th className="py-2.5 pr-3 text-right">Entries</th>
                    <th className="py-2.5 pr-3 text-right">Opening</th>
                    <th className="py-2.5 pr-3 text-right">Credits</th>
                    <th className="py-2.5 pr-3 text-right">Debits</th>
                    <th className="py-2.5 pr-3 text-right">Interest (Sim)</th>
                    <th className="py-2.5 pr-3 text-right">Closing</th>
                    <th className="py-2.5 pr-3">SHA-256</th>
                    <th className="py-2.5">Export</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {statementsQuery.data?.statements.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50/80">
                      <td className="py-3 pr-3 font-mono font-semibold text-slate-900">
                        <p>{s.account_number}</p>
                        <p className="text-[10px] font-sans font-normal text-slate-400">
                          {new Date(s.created_at).toLocaleDateString()}
                        </p>
                      </td>
                      <td className="py-3 pr-3 text-right tabular-nums text-slate-600">{s.entry_count}</td>
                      <td className="py-3 pr-3 text-right tabular-nums">${Number(s.opening_balance).toFixed(2)}</td>
                      <td className="py-3 pr-3 text-right tabular-nums text-emerald-700 font-medium">
                        +${Number(s.total_credits).toFixed(2)}
                      </td>
                      <td className="py-3 pr-3 text-right tabular-nums text-rose-700 font-medium">
                        -${Number(s.total_debits).toFixed(2)}
                      </td>
                      <td className="py-3 pr-3 text-right tabular-nums text-slate-700">
                        ${Number(s.interest_earned).toFixed(2)}
                      </td>
                      <td className="py-3 pr-3 text-right tabular-nums font-bold text-slate-900">
                        ${Number(s.closing_balance).toFixed(2)}
                      </td>
                      <td className="py-3 pr-3">
                        <button
                          type="button"
                          onClick={() => copyChecksum(s.checksum)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 font-mono text-[10px] text-slate-700"
                          title={s.checksum}
                        >
                          {s.checksum.slice(0, 10)}…
                          {copiedHash === s.checksum ? (
                            <Check className="h-3 w-3 text-emerald-600" />
                          ) : (
                            <Copy className="h-3 w-3 text-slate-400" />
                          )}
                        </button>
                      </td>
                      <td className="py-3">
                        <button
                          type="button"
                          disabled={downloadingId === s.id}
                          onClick={() => downloadCsv(s.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 hover:bg-slate-100 text-xs font-semibold disabled:opacity-50"
                        >
                          <Download className="h-3.5 w-3.5" />
                          {downloadingId === s.id ? 'Exporting...' : 'CSV'}
                        </button>
                      </td>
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
