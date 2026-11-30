'use client';

import React, { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import { TransferSchema } from '@/lib/schemas';
import { useAuth } from '@/components/Providers';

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
      }>('/transfers?limit=40'),
  });

  const [sourceAccountId, setSourceAccountId] = useState('');
  const [destinationAccountNumber, setDestinationAccountNumber] = useState('FC-USD-10000003');
  const [amount, setAmount] = useState('125.00');
  const [description, setDescription] = useState('Simulated wallet transfer');
  const [transactionPin, setTransactionPin] = useState('1234');
  const [idempotencyKey, setIdempotencyKey] = useState(() => `web-${Date.now()}`);
  const [simulateFail, setSimulateFail] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!sourceAccountId && walletsQuery.data?.wallets[0]) {
      setSourceAccountId(walletsQuery.data.wallets[0].accountId);
    }
  }, [walletsQuery.data, sourceAccountId]);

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
      qc.invalidateQueries({ queryKey: ['ledger-invariant'] });
    },
    onError: (err: unknown) => {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Transfer failed' });
    },
  });

  return (
    <AppShell title="Transfers & Consistency Engine">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <h2 className="text-base font-bold text-slate-900">Execute Atomic Transfer</h2>
          {feedback && (
            <div
              role="status"
              className={`p-3 rounded-lg text-xs border ${
                feedback.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {feedback.text}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              transferMut.mutate();
            }}
            className="space-y-3"
          >
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Source Wallet</label>
              <select
                value={sourceAccountId}
                onChange={(e) => setSourceAccountId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {walletsQuery.data?.wallets.map((w) => (
                  <option key={w.accountId} value={w.accountId}>
                    {w.label} (${w.availableBalance})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Quick Select Beneficiary</label>
              <select
                onChange={(e) => {
                  if (e.target.value) setDestinationAccountNumber(e.target.value);
                }}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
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
              <label className="block text-xs font-semibold text-slate-700 mb-1">Destination Account Number</label>
              <input
                required
                value={destinationAccountNumber}
                onChange={(e) => setDestinationAccountNumber(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Amount (USD)</label>
                <input
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">PIN (&gt;= $500)</label>
                <input
                  value={transactionPin}
                  onChange={(e) => setTransactionPin(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Idempotency-Key</label>
              <div className="flex gap-2">
                <input
                  required
                  value={idempotencyKey}
                  onChange={(e) => setIdempotencyKey(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono"
                />
                <button
                  type="button"
                  onClick={() => setIdempotencyKey(`web-${Date.now()}`)}
                  className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs hover:bg-slate-100"
                >
                  New Key
                </button>
              </div>
              <p className="text-[11px] text-slate-500 mt-1">
                Submit twice with the same key to verify idempotent replay protection.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Description</label>
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={simulateFail}
                onChange={(e) => setSimulateFail(e.target.checked)}
              />
              Simulate clearing failure (verifies hold release)
            </label>

            <button
              type="submit"
              disabled={transferMut.isPending}
              className="w-full py-2.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white font-semibold text-sm"
            >
              {transferMut.isPending ? 'Processing Transfer...' : 'Submit Transfer'}
            </button>
          </form>
        </section>

        <section className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-5">
          <h2 className="text-base font-bold text-slate-900 mb-3">Transaction History &amp; States</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3">Reference</th>
                  <th className="py-2 pr-3">Route</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3 text-right">Amount</th>
                  <th className="py-2 text-right">Fee</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {txQuery.data?.transactions.map((t) => (
                  <tr key={t.id}>
                    <td className="py-2.5 pr-3">
                      <p className="font-mono font-semibold">{t.reference_code}</p>
                      <p className="text-[11px] text-slate-500">{t.description}</p>
                      {t.failure_reason && <p className="text-[11px] text-red-600">{t.failure_reason}</p>}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[11px]">
                      {t.source_account_number ?? 'SYS'} → {t.destination_account_number ?? 'EXT'}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`px-2 py-0.5 rounded font-semibold ${
                          t.status === 'SETTLED'
                            ? 'bg-emerald-100 text-emerald-800'
                            : t.status === 'REVERSED'
                              ? 'bg-purple-100 text-purple-800'
                              : t.status === 'FAILED'
                                ? 'bg-red-100 text-red-800'
                                : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {t.status}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-semibold">${Number(t.amount).toFixed(2)}</td>
                    <td className="py-2.5 text-right text-slate-500">${Number(t.fee_amount).toFixed(2)}</td>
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
