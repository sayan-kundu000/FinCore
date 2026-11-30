'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import { DisputeSchema } from '@/lib/schemas';
import { useAuth } from '@/components/Providers';

export default function DisputesPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const isStaff = user && user.role !== 'customer';

  const txQuery = useQuery({
    queryKey: ['tx-for-disputes'],
    enabled: Boolean(user),
    queryFn: () =>
      apiFetch<{ transactions: Array<{ id: string; reference_code: string; amount: string; status: string }> }>(
        '/transfers?status=SETTLED'
      ),
  });

  const disputesQuery = useQuery({
    queryKey: ['disputes'],
    enabled: Boolean(user),
    queryFn: () =>
      apiFetch<{
        disputes: Array<{
          id: string;
          reference_code: string;
          reason_code: string;
          description: string;
          amount: string;
          status: string;
          resolution_notes: string | null;
        }>;
      }>('/disputes'),
  });

  const [transactionId, setTransactionId] = useState('');
  const [reasonCode, setReasonCode] = useState('DUPLICATE_CHARGE');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);

  const fileMut = useMutation({
    mutationFn: async () => {
      const valid = DisputeSchema.parse({
        transactionId: transactionId || txQuery.data?.transactions[0]?.id,
        reasonCode,
        description,
      });
      return apiFetch('/disputes', { method: 'POST', body: JSON.stringify(valid) });
    },
    onSuccess: () => {
      setDescription('');
      setError(null);
      qc.invalidateQueries({ queryKey: ['disputes'] });
    },
    onError: (err: unknown) => setError(err instanceof Error ? err.message : 'Failed to file dispute'),
  });

  const resolveMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'RESOLVED_REFUNDED' | 'REJECTED' }) =>
      apiFetch(`/disputes/${id}/resolve`, {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          resolutionNotes: status === 'RESOLVED_REFUNDED' ? 'Refund approved via double-entry reversal' : 'Dispute rejected after review',
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['disputes'] });
      qc.invalidateQueries({ queryKey: ['wallets'] });
    },
  });

  return (
    <AppShell title="Disputes & Refunds">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="bg-white rounded-xl border border-slate-200 p-5">
          <h2 className="text-base font-bold text-slate-900 mb-3">Raise a Transaction Dispute</h2>
          {error && <p role="alert" className="mb-3 text-xs text-red-600">{error}</p>}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              fileMut.mutate();
            }}
            className="space-y-3"
          >
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Settled Transaction</label>
              <select
                value={transactionId || txQuery.data?.transactions[0]?.id || ''}
                onChange={(e) => setTransactionId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white font-mono"
              >
                {txQuery.data?.transactions.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.reference_code} (${Number(t.amount).toFixed(2)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Reason Code</label>
              <select
                value={reasonCode}
                onChange={(e) => setReasonCode(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value="DUPLICATE_CHARGE">Duplicate Charge</option>
                <option value="UNAUTHORIZED">Unauthorized Activity</option>
                <option value="AMOUNT_MISMATCH">Amount Mismatch</option>
                <option value="SERVICE_NOT_RECEIVED">Service Not Received</option>
                <option value="OTHER">Other</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Details</label>
              <textarea
                required
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Explain the issue for our support team..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={fileMut.isPending}
              className="w-full py-2 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold"
            >
              Submit Dispute
            </button>
          </form>
        </section>

        <section className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-5">
          <h2 className="text-base font-bold text-slate-900 mb-3">Dispute Queue</h2>
          <div className="space-y-3">
            {disputesQuery.data?.disputes.map((d) => (
              <div key={d.id} className="p-4 rounded-lg border border-slate-200 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold">{d.reference_code} · ${Number(d.amount).toFixed(2)}</span>
                  <span className="px-2 py-0.5 rounded bg-slate-100 text-xs font-semibold">{d.status}</span>
                </div>
                <p className="text-xs font-semibold text-slate-700">{d.reason_code}</p>
                <p className="text-sm text-slate-600">{d.description}</p>
                {d.resolution_notes && <p className="text-xs text-emerald-700">Resolution: {d.resolution_notes}</p>}
                {isStaff && (d.status === 'OPEN' || d.status === 'UNDER_REVIEW') && (
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => resolveMut.mutate({ id: d.id, status: 'RESOLVED_REFUNDED' })}
                      className="px-3 py-1 rounded bg-emerald-600 text-white text-xs font-semibold"
                    >
                      Approve &amp; Refund (Atomic Reversal)
                    </button>
                    <button
                      type="button"
                      onClick={() => resolveMut.mutate({ id: d.id, status: 'REJECTED' })}
                      className="px-3 py-1 rounded bg-rose-600 text-white text-xs font-semibold"
                    >
                      Reject
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
