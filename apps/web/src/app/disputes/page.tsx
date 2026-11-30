'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ShieldAlert, XCircle } from 'lucide-react';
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
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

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
      setFeedback({ type: 'ok', text: 'Dispute submitted cleanly and routed to the operations review queue.' });
      qc.invalidateQueries({ queryKey: ['disputes'] });
    },
    onError: (err: unknown) =>
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to file dispute' }),
  });

  const resolveMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'RESOLVED_REFUNDED' | 'REJECTED' }) =>
      apiFetch(`/disputes/${id}/resolve`, {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          resolutionNotes:
            status === 'RESOLVED_REFUNDED'
              ? 'Refund approved via atomic double-entry reversal'
              : 'Dispute rejected after evidence review',
        }),
      }),
    onSuccess: (_data, vars) => {
      setFeedback({
        type: 'ok',
        text:
          vars.status === 'RESOLVED_REFUNDED'
            ? 'Dispute approved and compensating double-entry refund posted.'
            : 'Dispute marked REJECTED.',
      });
      qc.invalidateQueries({ queryKey: ['disputes'] });
      qc.invalidateQueries({ queryKey: ['wallets'] });
      qc.invalidateQueries({ queryKey: ['ledger-invariant'] });
    },
    onError: (err: unknown) =>
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Could not update dispute resolution' }),
  });

  return (
    <AppShell title="Disputes & Refunds">
      <div className="space-y-6">
        {feedback && (
          <div
            role="alert"
            className={`p-3.5 rounded-xl border text-xs font-medium ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/90 p-5 shadow-card h-fit">
            <h2 className="text-base font-bold text-slate-900 mb-1">Raise a Transaction Dispute</h2>
            <p className="text-xs text-slate-500 mb-4">Contest a settled transfer for support &amp; finance review</p>

            {txQuery.isLoading ? (
              <div className="h-32 bg-slate-100 rounded-xl skeleton-pulse" />
            ) : txQuery.data?.transactions.length === 0 ? (
              <div className="p-4 rounded-xl bg-slate-50 border border-dashed border-slate-200 text-xs text-slate-600">
                No settled transactions eligible for dispute yet. Complete a transfer first.
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setFeedback(null);
                  fileMut.mutate();
                }}
                className="space-y-3"
              >
                <div>
                  <label htmlFor="disp-tx" className="block text-xs font-semibold text-slate-700 mb-1">
                    Settled Transaction
                  </label>
                  <select
                    id="disp-tx"
                    value={transactionId || txQuery.data?.transactions[0]?.id || ''}
                    onChange={(e) => setTransactionId(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs bg-white font-mono focus:border-brand-500"
                  >
                    {txQuery.data?.transactions.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.reference_code} (${Number(t.amount).toFixed(2)})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="disp-reason" className="block text-xs font-semibold text-slate-700 mb-1">
                    Reason Code
                  </label>
                  <select
                    id="disp-reason"
                    value={reasonCode}
                    onChange={(e) => setReasonCode(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm bg-white focus:border-brand-500"
                  >
                    <option value="DUPLICATE_CHARGE">Duplicate Charge</option>
                    <option value="UNAUTHORIZED">Unauthorized Activity</option>
                    <option value="AMOUNT_MISMATCH">Amount Mismatch</option>
                    <option value="SERVICE_NOT_RECEIVED">Service Not Received</option>
                    <option value="OTHER">Other</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="disp-desc" className="block text-xs font-semibold text-slate-700 mb-1">
                    Incident Details
                  </label>
                  <textarea
                    id="disp-desc"
                    required
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Explain the discrepancy (min 10 characters)..."
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:border-brand-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={fileMut.isPending}
                  className="w-full py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-sm font-semibold transition shadow-sm"
                >
                  {fileMut.isPending ? 'Submitting...' : 'Submit Dispute'}
                </button>
              </form>
            )}
          </section>

          <section className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/90 p-5 shadow-card">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-brand-600" />
                Dispute Resolution Queue
              </h2>
              <span className="text-xs text-slate-500">{disputesQuery.data?.disputes.length ?? 0} case(s)</span>
            </div>

            {disputesQuery.isLoading ? (
              <div className="space-y-3">
                <div className="h-20 bg-slate-100 rounded-xl skeleton-pulse" />
                <div className="h-20 bg-slate-100 rounded-xl skeleton-pulse" />
              </div>
            ) : disputesQuery.data?.disputes.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-xl">
                No disputes filed yet. Open disputes appear here for support and finance review.
              </div>
            ) : (
              <div className="space-y-3">
                {disputesQuery.data?.disputes.map((d) => (
                  <div key={d.id} className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-slate-900 tabular-nums">
                        {d.reference_code} · ${Number(d.amount).toFixed(2)}
                      </span>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold ${
                          d.status === 'RESOLVED_REFUNDED'
                            ? 'bg-emerald-100 text-emerald-800'
                            : d.status === 'REJECTED'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {d.status}
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-slate-700">{d.reason_code}</p>
                    <p className="text-sm text-slate-600">{d.description}</p>
                    {d.resolution_notes && (
                      <p className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                        Resolution: {d.resolution_notes}
                      </p>
                    )}
                    {isStaff && (d.status === 'OPEN' || d.status === 'UNDER_REVIEW') && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          disabled={resolveMut.isPending}
                          onClick={() => resolveMut.mutate({ id: d.id, status: 'RESOLVED_REFUNDED' })}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Approve &amp; Refund (Atomic Reversal)
                        </button>
                        <button
                          type="button"
                          disabled={resolveMut.isPending}
                          onClick={() => resolveMut.mutate({ id: d.id, status: 'REJECTED' })}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Reject
                        </button>
                      </div>
                    )}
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
