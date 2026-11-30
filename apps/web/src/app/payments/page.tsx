'use client';

import React, { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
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
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!walletAccountId && walletsQuery.data?.wallets[0]) {
      setWalletAccountId(walletsQuery.data.wallets[0].accountId);
    }
  }, [walletsQuery.data, walletAccountId]);

  useEffect(() => {
    if (!selectedPi && intentsQuery.data?.paymentIntents[0]) {
      setSelectedPi(intentsQuery.data.paymentIntents[0].provider_intent_id);
    }
  }, [intentsQuery.data, selectedPi]);

  const createPiMut = useMutation({
    mutationFn: () =>
      apiFetch<{ paymentIntent: { provider_intent_id: string } }>('/payment-intents', {
        method: 'POST',
        body: JSON.stringify({ walletAccountId, amount, currency: 'USD' }),
      }),
    onSuccess: (d) => {
      setMsg(`Created SimulatedPay intent ${d.paymentIntent.provider_intent_id}`);
      setSelectedPi(d.paymentIntent.provider_intent_id);
      qc.invalidateQueries({ queryKey: ['payment-intents'] });
    },
  });

  const confirmPiMut = useMutation({
    mutationFn: ({ id, simulateFailure }: { id: string; simulateFailure: boolean }) =>
      apiFetch(`/payment-intents/${id}/confirm`, {
        method: 'POST',
        body: JSON.stringify({ simulateFailure }),
      }),
    onSuccess: () => {
      setMsg('Payment intent updated.');
      qc.invalidateQueries({ queryKey: ['payment-intents'] });
      qc.invalidateQueries({ queryKey: ['wallets'] });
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
      setMsg(`Signed Webhook Result: ${res.status} (deduplicated=${String(res.deduplicated)})`);
      qc.invalidateQueries({ queryKey: ['payment-intents'] });
      qc.invalidateQueries({ queryKey: ['wallets'] });
    },
  });

  return (
    <AppShell title="SimulatedPay Intents & Signed Webhooks">
      <div className="space-y-6">
        {msg && (
          <div role="status" className="p-3 rounded-lg bg-sky-50 border border-sky-200 text-sm text-sky-900">
            {msg}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
            <h2 className="text-base font-bold text-slate-900">1. Create SimulatedPay Intent</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createPiMut.mutate();
              }}
              className="space-y-3"
            >
              <select
                value={walletAccountId}
                onChange={(e) => setWalletAccountId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {walletsQuery.data?.wallets.map((w) => (
                  <option key={w.accountId} value={w.accountId}>
                    {w.label} (${w.availableBalance})
                  </option>
                ))}
              </select>
              <input
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
              />
              <button
                type="submit"
                disabled={createPiMut.isPending}
                className="px-4 py-2 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold"
              >
                Create Payment Intent
              </button>
            </form>
          </section>

          <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
            <h2 className="text-base font-bold text-slate-900">2. Trigger Signed HMAC Webhook (Deduplication &amp; Mismatch Lab)</h2>
            <div className="space-y-2.5 text-sm">
              <div className="flex gap-2">
                <input
                  value={webhookEventId}
                  onChange={(e) => setWebhookEventId(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono"
                />
                <button
                  type="button"
                  onClick={() => setWebhookEventId(`evt_ui_${Date.now()}`)}
                  className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs"
                >
                  New Event ID
                </button>
              </div>
              <input
                value={selectedPi}
                onChange={(e) => setSelectedPi(e.target.value)}
                placeholder="providerIntentId"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono"
              />
              <input
                value={webhookAmount}
                onChange={(e) => setWebhookAmount(e.target.value)}
                placeholder="Settlement Amount (change to trigger mismatch!)"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono"
              />
              <button
                type="button"
                disabled={!selectedPi || sendSignedWebhookMut.isPending}
                onClick={() => sendSignedWebhookMut.mutate()}
                className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold"
              >
                Emit HMAC-Signed Webhook
              </button>
            </div>
          </section>
        </div>

        <section className="bg-white rounded-xl border border-slate-200 p-5">
          <h2 className="text-base font-bold text-slate-900 mb-3">Payment Intents</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3">Provider Intent ID</th>
                  <th className="py-2 pr-3">Amount</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {intentsQuery.data?.paymentIntents.map((pi) => (
                  <tr key={pi.id}>
                    <td className="py-2.5 pr-3 font-mono">{pi.provider_intent_id}</td>
                    <td className="py-2.5 pr-3 font-semibold">${Number(pi.amount).toFixed(2)} {pi.currency}</td>
                    <td className="py-2.5 pr-3">
                      <span className="px-2 py-0.5 rounded bg-slate-100 font-semibold">{pi.status}</span>
                    </td>
                    <td className="py-2.5 flex gap-2">
                      {pi.status === 'REQUIRES_CONFIRMATION' && (
                        <>
                          <button
                            type="button"
                            onClick={() => confirmPiMut.mutate({ id: pi.id, simulateFailure: false })}
                            className="px-2 py-1 rounded bg-emerald-600 text-white text-[11px] font-semibold"
                          >
                            Confirm Success
                          </button>
                          <button
                            type="button"
                            onClick={() => confirmPiMut.mutate({ id: pi.id, simulateFailure: true })}
                            className="px-2 py-1 rounded bg-rose-600 text-white text-[11px] font-semibold"
                          >
                            Simulate Failure
                          </button>
                        </>
                      )}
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
