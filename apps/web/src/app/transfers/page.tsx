'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, Check, Copy, Lock, RefreshCw } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import { TransferSchema } from '@/lib/schemas';
import { useAuth } from '@/components/Providers';

function estimateStandardFee(amountStr: string): { fee: number; total: number; valid: boolean } {
  const num = Number(amountStr);
  if (!Number.isFinite(num) || num <= 0) {
    return { fee: 0, total: 0, valid: false };
  }
  let fee = 0;
  if (num >= 10) {
    // Matches STANDARD tier: 0.50%, min $0.25, max $25.00
    fee = Math.round(num * 0.005 * 100) / 100;
    if (fee < 0.25) fee = 0.25;
    if (fee > 25) fee = 25;
  }
  return { fee, total: Math.round((num + fee) * 100) / 100, valid: true };
}

export default function TransfersPage() {
  const { user } = useAuth();
  const qc = useQueryClient();

  const walletsQuery = useQuery({
    queryKey: ['wallets'],
    enabled: Boolean(user),
    queryFn: () =>
      apiFetch<{ wallets: Array<{ accountId: string; accountNumber: string; label: string; availableBalance: string }> }>(
        '/wallets'
      ),
  });

  const benQuery = useQuery({
    queryKey: ['beneficiaries'],
    enabled: Boolean(user),
    queryFn: () =>
      apiFetch<{ beneficiaries: Array<{ id: string; name: string; account_number: string }> }>('/beneficiaries'),
  });

  const txQuery = useQuery({
    queryKey: ['transactions-all'],
    enabled: Boolean(user),
    queryFn: () =>
      apiFetch<{
        transactions: Array<{
          id: string;
          reference_code: string;
          type: string;
          status: string;
          source_account_number: string;
          destination_account_number: string;
          amount: string;
          fee_amount: string;
          description: string;
          failure_reason: string | null;
          created_at: string;
        }>;
      }>('/transfers?limit=50'),
  });

  const [sourceAccountId, setSourceAccountId] = useState('');
  const [destinationAccountNumber, setDestinationAccountNumber] = useState('FC-USD-10000003');
  const [amount, setAmount] = useState('125.00');
  const [description, setDescription] = useState('Simulated wallet transfer');
  const [transactionPin, setTransactionPin] = useState('1234');
  const [idempotencyKey, setIdempotencyKey] = useState(() => `web-${Date.now()}`);
  const [simulateFail, setSimulateFail] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'SETTLED' | 'FAILED' | 'REVERSED'>('ALL');
  const [copiedRef, setCopiedRef] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const to = new URLSearchParams(window.location.search).get('to');
      if (to) setDestinationAccountNumber(to);
    }
  }, []);

  useEffect(() => {
    if (!sourceAccountId && walletsQuery.data?.wallets[0]) {
      setSourceAccountId(walletsQuery.data.wallets[0].accountId);
    }
  }, [walletsQuery.data, sourceAccountId]);

  const pinRequired = Number(amount) >= 500;
  const feePreview = useMemo(() => estimateStandardFee(amount), [amount]);

  const filteredTransactions = useMemo(() => {
    const txs = txQuery.data?.transactions ?? [];
    if (statusFilter === 'ALL') return txs;
    return txs.filter((t) => t.status === statusFilter);
  }, [txQuery.data, statusFilter]);

  const transferMut = useMutation({
    mutationFn: async () => {
      const valid = TransferSchema.parse({
        sourceAccountId,
        destinationAccountNumber,
        amount,
        currency: 'USD',
        description,
        transactionPin: Number(amount) >= 500 ? transactionPin : undefined,
        simulateSettlementFailure: simulateFail,
      });
      return apiFetch<{
        idempotentReplay?: boolean;
        transaction: { referenceCode: string; status: string; amount: string; feeAmount: string };
      }>('/transfers', {
        method: 'POST',
        idempotencyKey,
        body: JSON.stringify(valid),
      });
    },
    onSuccess: (data) => {
      setFeedback({
        type: 'ok',
        text: `${data.idempotentReplay ? '[IDEMPOTENT REPLAY] ' : ''}Transfer ${data.transaction.referenceCode} ${data.transaction.status} ($${data.transaction.amount} + $${data.transaction.feeAmount} fee).`,
      });
      qc.invalidateQueries({ queryKey: ['wallets'] });
      qc.invalidateQueries({ queryKey: ['transactions-all'] });
      qc.invalidateQueries({ queryKey: ['transactions-recent'] });
      qc.invalidateQueries({ queryKey: ['ledger-invariant'] });
    },
    onError: (err: unknown) => {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Transfer failed' });
    },
  });

  function copyRef(refCode: string) {
    navigator.clipboard?.writeText(refCode);
    setCopiedRef(refCode);
    setTimeout(() => setCopiedRef((prev) => (prev === refCode ? null : prev)), 1500);
  }

  return (
    <AppShell title="Transfers & Consistency Engine">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/90 p-5 shadow-card space-y-4 h-fit">
          <div>
            <h2 className="text-base font-bold text-slate-900">Execute Atomic Transfer</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Pessimistic row-locked double-entry posting with idempotent replay keys
            </p>
          </div>

          {feedback && (
            <div
              role="status"
              className={`p-3 rounded-xl text-xs font-medium border ${feedback.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
            >
              {feedback.text}
            </div>
          )}

          {walletsQuery.data?.wallets.length === 0 ? (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
              No source wallets on this user account.{' '}
              <Link href="/wallets" className="font-semibold underline">
                Create a simulated wallet
              </Link>{' '}
              or switch to Customer Alice.
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setFeedback(null);
                transferMut.mutate();
              }}
              className="space-y-3.5"
            >
              <div>
                <label htmlFor="tx-source" className="block text-xs font-semibold text-slate-700 mb-1">
                  Source Wallet
                </label>
                <select
                  id="tx-source"
                  value={sourceAccountId}
                  onChange={(e) => setSourceAccountId(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm bg-white focus:border-brand-500"
                >
                  {walletsQuery.data?.wallets.map((w) => (
                    <option key={w.accountId} value={w.accountId}>
                      {w.label} (${w.availableBalance})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="tx-ben" className="block text-xs font-semibold text-slate-700 mb-1">
                  Quick Select Beneficiary
                </label>
                <select
                  id="tx-ben"
                  onChange={(e) => {
                    if (e.target.value) setDestinationAccountNumber(e.target.value);
                  }}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm bg-white focus:border-brand-500"
                >
                  <option value="">-- Choose saved beneficiary --</option>
                  {benQuery.data?.beneficiaries.map((b) => (
                    <option key={b.id} value={b.account_number}>
                      {b.name} ({b.account_number})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="tx-dest" className="block text-xs font-semibold text-slate-700 mb-1">
                  Destination Account Number
                </label>
                <input
                  id="tx-dest"
                  required
                  value={destinationAccountNumber}
                  onChange={(e) => setDestinationAccountNumber(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-mono focus:border-brand-500"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label htmlFor="tx-amount" className="block text-xs font-semibold text-slate-700">
                    Amount (USD)
                  </label>
                  <div className="flex gap-1.5">
                    {['25.00', '125.00', '550.00'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setAmount(preset)}
                        className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200 text-[11px] font-mono text-slate-700"
                      >
                        ${preset}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <input
                    id="tx-amount"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-mono focus:border-brand-500"
                  />
                  <div className="relative">
                    <input
                      aria-label="Transaction PIN for transfers >= $500"
                      value={transactionPin}
                      onChange={(e) => setTransactionPin(e.target.value)}
                      placeholder={pinRequired ? 'PIN required (1234)' : 'PIN if >= $500'}
                      className={`w-full px-3.5 py-2 rounded-xl border text-sm font-mono ${pinRequired
                        ? 'border-amber-400 bg-amber-50/70 text-amber-950 focus:border-amber-500'
                        : 'border-slate-300 bg-white'
                        }`}
                    />
                    {pinRequired && <Lock className="h-3.5 w-3.5 text-amber-600 absolute right-3 top-1/2 -translate-y-1/2" />}
                  </div>
                </div>
                {pinRequired && (
                  <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 font-medium">
                    High-value confirmation active (&gt;= $500.00): demo PIN is <code className="font-mono font-bold">1234</code>.
                  </p>
                )}
              </div>

              {/* Fee Preview Card */}
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/90 text-xs space-y-1.5">
                <div className="flex justify-between text-slate-600">
                  <span>Estimated STANDARD Fee (0.50%, waived &lt; $10)</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {feePreview.valid ? `$${feePreview.fee.toFixed(2)}` : '--'}
                  </span>
                </div>
                <div className="flex justify-between text-slate-900 font-bold pt-1 border-t border-slate-200/70">
                  <span>Total Wallet Debit</span>
                  <span className="font-mono tabular-nums">
                    {feePreview.valid ? `$${feePreview.total.toFixed(2)}` : '--'}
                  </span>
                </div>
              </div>

              <div>
                <label htmlFor="tx-idem" className="block text-xs font-semibold text-slate-700 mb-1">
                  Idempotency-Key
                </label>
                <div className="flex gap-2">
                  <input
                    id="tx-idem"
                    required
                    value={idempotencyKey}
                    onChange={(e) => setIdempotencyKey(e.target.value)}
                    className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setIdempotencyKey(`web-${Date.now()}`)}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold hover:bg-slate-100"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    New Key
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  Submit twice with the same key to verify idempotent replay protection without double-debiting.
                </p>
              </div>

              <div>
                <label htmlFor="tx-desc" className="block text-xs font-semibold text-slate-700 mb-1">
                  Description
                </label>
                <input
                  id="tx-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 p-2.5 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={simulateFail}
                  onChange={(e) => setSimulateFail(e.target.checked)}
                />
                <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                <span>Simulate clearing failure (verifies atomic hold release)</span>
              </label>

              <button
                type="submit"
                disabled={transferMut.isPending || !sourceAccountId}
                className="w-full py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white font-semibold text-sm transition shadow-xs"
              >
                {transferMut.isPending ? 'Processing Atomic Transfer...' : 'Submit Transfer'}
              </button>
            </form>
          )}
        </section>

        <section className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/90 p-5 shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">Transaction History &amp; States</h2>
              <p className="text-xs text-slate-500">Full state machine transitions with fees and failure traces</p>
            </div>
            <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-semibold">
              {(['ALL', 'SETTLED', 'FAILED', 'REVERSED'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setStatusFilter(tab)}
                  className={`px-2.5 py-1 rounded-lg transition ${statusFilter === tab ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>

          {txQuery.isLoading ? (
            <div className="space-y-2.5">
              <div className="h-12 bg-slate-100 rounded-xl skeleton-pulse" />
              <div className="h-12 bg-slate-100 rounded-xl skeleton-pulse" />
              <div className="h-12 bg-slate-100 rounded-xl skeleton-pulse" />
            </div>
          ) : filteredTransactions.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-xl">
              No transactions match this filter.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="py-2.5 pr-3">Reference</th>
                    <th className="py-2.5 pr-3">Route</th>
                    <th className="py-2.5 pr-3">Status</th>
                    <th className="py-2.5 pr-3 text-right">Amount</th>
                    <th className="py-2.5 text-right">Fee</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredTransactions.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-50/80">
                      <td className="py-3 pr-3">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-semibold text-slate-900">{t.reference_code}</span>
                          <button
                            type="button"
                            onClick={() => copyRef(t.reference_code)}
                            aria-label={`Copy ${t.reference_code}`}
                            className="p-0.5 rounded hover:bg-slate-200 text-slate-400 hover:text-slate-700"
                          >
                            {copiedRef === t.reference_code ? (
                              <Check className="h-3 w-3 text-emerald-600" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        </div>
                        <p className="text-[11px] text-slate-500">{t.description}</p>
                        {t.failure_reason && <p className="text-[11px] text-rose-600 mt-0.5">{t.failure_reason}</p>}
                      </td>
                      <td className="py-3 pr-3 font-mono text-[11px] text-slate-600">
                        <span className="inline-flex items-center gap-1">
                          {t.source_account_number ?? 'SYS'}
                          <ArrowRight className="h-3 w-3 text-slate-400" />
                          {t.destination_account_number ?? 'EXT'}
                        </span>
                      </td>
                      <td className="py-3 pr-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${t.status === 'SETTLED'
                            ? 'bg-emerald-100 text-emerald-800'
                            : t.status === 'REVERSED'
                              ? 'bg-purple-100 text-purple-800'
                              : t.status === 'FAILED'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                        >
                          {t.status}
                        </span>
                      </td>
                      <td className="py-3 pr-3 text-right font-semibold tabular-nums text-slate-900">
                        ${Number(t.amount).toFixed(2)}
                      </td>
                      <td className="py-3 text-right tabular-nums text-slate-500">
                        ${Number(t.fee_amount).toFixed(2)}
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
