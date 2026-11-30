'use client';

import React, { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { CreditCard, KeyRound, RefreshCw, ShieldCheck, XCircle } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/components/Providers';

export default function PaymentsPage() {
  const { user } = useAuth();
  const qc = useQueryClient();

  const walletsQuery = useQuery({
    queryKey: ['wallets'],
    enabled: Boolean(user),
    queryFn: () =>
      apiFetch<{ wallets: Array<{ accountId: string; label: string; availableBalance: string }> }>('/wallets'),
  });

  const intentsQuery = useQuery({
    queryKey: ['payment-intents'],
    enabled: Boolean(user),
    queryFn: () =>
      apiFetch<{
        paymentIntents: Array<{
          id: string;
          provider_intent_id: string;
          amount: string;
          currency: string;
          status: string;
          failure_code: string | null;
        }>;
      }>('/payment-intents'),
  });

  const [walletAccountId, setWalletAccountId] = useState('');
  const [amount, setAmount] = useState('250.00');
  const [webhookEventId, setWebhookEventId] = useState(() => `evt_ui_${Date.now()}`);
  const [selectedPi, setSelectedPi] = useState('');
  const [webhookAmount, setWebhookAmount] = useState('250.00');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!walletAccountId && walletsQuery.data?.wallets[0]) {
      setWalletAccountId(walletsQuery.data.wallets[0].accountId);
    }
  }, [walletsQuery.data, walletAccountId]);

  useEffect(() => {
    if (!selectedPi && intentsQuery.data?.paymentIntents[0]) {
      const first = intentsQuery.data.paymentIntents[0];
      setSelectedPi(first.provider_intent_id);
      setWebhookAmount(Number(first.amount).toFixed(2));
    }
  }, [intentsQuery.data, selectedPi]);

  const createPiMut = useMutation({
    mutationFn: () =>
      apiFetch<{ paymentIntent: { provider_intent_id: string; amount: string } }>('/payment-intents', {
        method: 'POST',
        body: JSON.stringify({ walletAccountId, amount, currency: 'USD' }),
      }),
    onSuccess: (d) => {
      setFeedback({ type: 'ok', text: `Created SimulatedPay intent ${d.paymentIntent.provider_intent_id}.` });
      setSelectedPi(d.paymentIntent.provider_intent_id);
      setWebhookAmount(Number(amount).toFixed(2));
      qc.invalidateQueries({ queryKey: ['payment-intents'] });
    },
    onError: (err: unknown) => {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to create payment intent' });
    },
  });

  const confirmPiMut = useMutation({
    mutationFn: ({ id, simulateFailure }: { id: string; simulateFailure: boolean }) =>
      apiFetch(`/payment-intents/${id}/confirm`, {
        method: 'POST',
        body: JSON.stringify({ simulateFailure }),
      }),
    onSuccess: () => {
      setFeedback({ type: 'ok', text: 'Payment intent status updated cleanly.' });
      qc.invalidateQueries({ queryKey: ['payment-intents'] });
      qc.invalidateQueries({ queryKey: ['wallets'] });
      qc.invalidateQueries({ queryKey: ['ledger-invariant'] });
    },
    onError: (err: unknown) => {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Payment confirmation failed' });
    },
  });

  const sendSignedWebhookMut = useMutation({
    mutationFn: () =>
      apiFetch<{ status: string; deduplicated: boolean }>('/webhooks/simulate-signed', {
        method: 'POST',
        body: JSON.stringify({
          eventId: webhookEventId,
          eventType: 'payment_intent.succeeded',
          providerIntentId: selectedPi,
          amount: webhookAmount,
          currency: 'USD',
        }),
      }),
    onSuccess: (res) => {
      setFeedback({
        type: 'ok',
        text: `Signed HMAC Webhook Result: ${res.status} (deduplicated=${String(res.deduplicated)}).`,
      });
      qc.invalidateQueries({ queryKey: ['payment-intents'] });
      qc.invalidateQueries({ queryKey: ['wallets'] });
      qc.invalidateQueries({ queryKey: ['ledger-invariant'] });
    },
    onError: (err: unknown) => {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Webhook delivery failed' });
    },
  });

  return (
    <AppShell title="SimulatedPay Intents & Signed Webhooks">
      <div className="space-y-6">
        {feedback && (
          <div
            role="status"
            className={`p-3.5 rounded-xl border text-xs font-medium ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-card space-y-4">
            <div className="flex items-center gap-2">
              <span className="h-6 w-6 rounded-full bg-brand-50 text-brand-700 text-xs font-bold inline-flex items-center justify-center">
                1
              </span>
              <div>
                <h2 className="text-base font-bold text-slate-900">Create SimulatedPay Intent</h2>
                <p className="text-xs text-slate-500">Initiate an external gateway deposit or card hold</p>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setFeedback(null);
                createPiMut.mutate();
              }}
              className="space-y-3"
            >
              <div>
                <label htmlFor="pi-wallet" className="block text-xs font-semibold text-slate-700 mb-1">
                  Target Wallet
                </label>
                <select
                  id="pi-wallet"
                  value={walletAccountId}
                  onChange={(e) => setWalletAccountId(e.target.value)}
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
                <label htmlFor="pi-amount" className="block text-xs font-semibold text-slate-700 mb-1">
                  Amount (USD)
                </label>
                <input
                  id="pi-amount"
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-mono focus:border-brand-500"
                />
              </div>

              <button
                type="submit"
                disabled={!walletAccountId || createPiMut.isPending}
                className="w-full py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-sm font-semibold transition shadow-sm"
              >
                {createPiMut.isPending ? 'Creating Intent...' : 'Create Payment Intent'}
              </button>
            </form>
          </section>

          <section className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-card space-y-4">
            <div className="flex items-center gap-2">
              <span className="h-6 w-6 rounded-full bg-slate-900 text-white text-xs font-bold inline-flex items-center justify-center">
                2
              </span>
              <div>
                <h2 className="text-base font-bold text-slate-900">Signed HMAC Webhook Lab</h2>
                <p className="text-xs text-slate-500">
                  Test idempotent deduplication (reuse Event ID) or settlement mismatch alerts
                </p>
              </div>
            </div>

            <div className="space-y-3 text-sm">
              <div>
                <label htmlFor="wh-event" className="block text-xs font-semibold text-slate-700 mb-1">
                  Webhook Event ID
                </label>
                <div className="flex gap-2">
                  <input
                    id="wh-event"
                    value={webhookEventId}
                    onChange={(e) => setWebhookEventId(e.target.value)}
                    className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setWebhookEventId(`evt_ui_${Date.now()}`)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold hover:bg-slate-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    New ID
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="wh-pi" className="block text-xs font-semibold text-slate-700 mb-1">
                    Provider Intent ID
                  </label>
                  <input
                    id="wh-pi"
                    value={selectedPi}
                    onChange={(e) => setSelectedPi(e.target.value)}
                    placeholder="pi_sim_..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="wh-amount" className="block text-xs font-semibold text-slate-700">
                      Settlement Amount
                    </label>
                    <button
                      type="button"
                      onClick={() => setWebhookAmount((prev) => (Number(prev || 0) + 1).toFixed(2))}
                      className="text-[10px] font-semibold text-amber-700 hover:underline"
                    >
                      +$1 Mismatch
                    </button>
                  </div>
                  <input
                    id="wh-amount"
                    value={webhookAmount}
                    onChange={(e) => setWebhookAmount(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                  />
                </div>
              </div>

              <button
                type="button"
                disabled={!selectedPi || sendSignedWebhookMut.isPending}
                onClick={() => {
                  setFeedback(null);
                  sendSignedWebhookMut.mutate();
                }}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-sm font-semibold transition"
              >
                <KeyRound className="h-4 w-4" />
                {sendSignedWebhookMut.isPending ? 'Delivering Webhook...' : 'Emit HMAC-Signed Webhook'}
              </button>
            </div>
          </section>
        </div>

        <section className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-card">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-brand-600" />
              Payment Intents
            </h2>
            <span className="text-xs text-slate-500">{intentsQuery.data?.paymentIntents.length ?? 0} total</span>
          </div>

          {intentsQuery.isLoading ? (
            <div className="space-y-2.5">
              <div className="h-10 bg-slate-100 rounded-xl skeleton-pulse" />
              <div className="h-10 bg-slate-100 rounded-xl skeleton-pulse" />
            </div>
          ) : intentsQuery.data?.paymentIntents.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center border border-dashed border-slate-200 rounded-xl">
              No SimulatedPay intents created yet. Create one in Step 1 above.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="py-2.5 pr-3">Provider Intent ID</th>
                    <th className="py-2.5 pr-3 text-right">Amount</th>
                    <th className="py-2.5 pr-3">Status</th>
                    <th className="py-2.5">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {intentsQuery.data?.paymentIntents.map((pi) => (
                    <tr key={pi.id} className="hover:bg-slate-50/80">
                      <td className="py-3 pr-3 font-mono font-semibold text-slate-900">{pi.provider_intent_id}</td>
                      <td className="py-3 pr-3 text-right font-semibold tabular-nums">
                        ${Number(pi.amount).toFixed(2)} {pi.currency}
                      </td>
                      <td className="py-3 pr-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            pi.status === 'SUCCEEDED'
                              ? 'bg-emerald-100 text-emerald-800'
                              : pi.status === 'FAILED'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {pi.status}
                        </span>
                        {pi.failure_code && <span className="ml-2 text-[11px] text-rose-600">{pi.failure_code}</span>}
                      </td>
                      <td className="py-3 flex flex-wrap gap-2">
                        {pi.status === 'REQUIRES_CONFIRMATION' && (
                          <>
                            <button
                              type="button"
                              disabled={confirmPiMut.isPending}
                              onClick={() => confirmPiMut.mutate({ id: pi.id, simulateFailure: false })}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold"
                            >
                              <ShieldCheck className="h-3 w-3" />
                              Confirm Success
                            </button>
                            <button
                              type="button"
                              disabled={confirmPiMut.isPending}
                              onClick={() => confirmPiMut.mutate({ id: pi.id, simulateFailure: true })}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold"
                            >
                              <XCircle className="h-3 w-3" />
                              Simulate Failure
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedPi(pi.provider_intent_id);
                            setWebhookAmount(Number(pi.amount).toFixed(2));
                          }}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-100 text-[11px] font-medium text-slate-700"
                        >
                          Select in Lab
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
