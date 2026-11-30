'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Send, Trash2, UserPlus, Users } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import { BeneficiarySchema } from '@/lib/schemas';
import { useAuth } from '@/components/Providers';

export default function BeneficiariesPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [bankCode, setBankCode] = useState('FINCORE-SIM');
  const [nickname, setNickname] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const listQuery = useQuery({
    queryKey: ['beneficiaries'],
    enabled: Boolean(user),
    queryFn: () =>
      apiFetch<{
        beneficiaries: Array<{
          id: string;
          name: string;
          account_number: string;
          bank_code: string;
          currency: string;
          nickname: string | null;
          status: string;
        }>;
      }>('/beneficiaries'),
  });

  const addMut = useMutation({
    mutationFn: async () => {
      const valid = BeneficiarySchema.parse({ name, accountNumber, bankCode, currency: 'USD', nickname });
      return apiFetch('/beneficiaries', { method: 'POST', body: JSON.stringify(valid) });
    },
    onSuccess: () => {
      setFeedback({ type: 'ok', text: `Saved verified beneficiary "${name}".` });
      setName('');
      setAccountNumber('');
      setNickname('');
      qc.invalidateQueries({ queryKey: ['beneficiaries'] });
    },
    onError: (err: unknown) =>
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Could not add beneficiary' }),
  });

  const delMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/beneficiaries/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setFeedback({ type: 'ok', text: 'Beneficiary removed.' });
      qc.invalidateQueries({ queryKey: ['beneficiaries'] });
    },
    onError: (err: unknown) =>
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Could not remove beneficiary' }),
  });

  return (
    <AppShell title="Beneficiaries">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-card h-fit">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <UserPlus className="h-4 w-4 text-brand-600" />
              Add Beneficiary
            </h2>
            <button
              type="button"
              onClick={() => {
                setName('Bob Carter');
                setAccountNumber('FC-USD-10000003');
                setBankCode('FINCORE-SIM');
                setNickname('Bob Checking');
                setFeedback(null);
              }}
              className="text-[11px] font-semibold text-brand-600 hover:underline"
            >
              Prefill Sample
            </button>
          </div>

          {feedback && (
            <div
              role="alert"
              className={`mb-3 p-3 rounded-xl border text-xs font-medium ${feedback.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
            >
              {feedback.text}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              setFeedback(null);
              addMut.mutate();
            }}
            className="space-y-3"
          >
            <div>
              <label htmlFor="ben-name" className="block text-xs font-semibold text-slate-700 mb-1">
                Full Name
              </label>
              <input
                id="ben-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Bob Carter"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:border-brand-500"
              />
            </div>
            <div>
              <label htmlFor="ben-acc" className="block text-xs font-semibold text-slate-700 mb-1">
                Account Number
              </label>
              <input
                id="ben-acc"
                required
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                placeholder="FC-USD-10000003"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-mono focus:border-brand-500"
              />
            </div>
            <div>
              <label htmlFor="ben-bank" className="block text-xs font-semibold text-slate-700 mb-1">
                Bank Code (Simulated)
              </label>
              <input
                id="ben-bank"
                required
                value={bankCode}
                onChange={(e) => setBankCode(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-mono focus:border-brand-500"
              />
            </div>
            <div>
              <label htmlFor="ben-nick" className="block text-xs font-semibold text-slate-700 mb-1">
                Nickname (Optional)
              </label>
              <input
                id="ben-nick"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="e.g. Monthly Rent"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:border-brand-500"
              />
            </div>
            <button
              type="submit"
              disabled={addMut.isPending}
              className="w-full py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-sm font-semibold transition shadow-xs"
            >
              {addMut.isPending ? 'Saving...' : 'Save Beneficiary'}
            </button>
          </form>
        </section>

        <section className="lg:col-span-2 bg-white rounded-2xl border border-slate-200/90 p-5 shadow-card">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Users className="h-4 w-4 text-brand-600" />
              Saved Beneficiaries
            </h2>
            <span className="text-xs text-slate-500">{listQuery.data?.beneficiaries.length ?? 0} saved</span>
          </div>

          {listQuery.isLoading ? (
            <div className="space-y-3">
              <div className="h-16 rounded-xl bg-slate-100 skeleton-pulse" />
              <div className="h-16 rounded-xl bg-slate-100 skeleton-pulse" />
            </div>
          ) : listQuery.data?.beneficiaries.length === 0 ? (
            <div className="p-8 rounded-xl border border-dashed border-slate-200 text-center text-sm text-slate-500">
              No beneficiaries saved yet. Use <strong className="text-slate-700">Prefill Sample</strong> on the left
              for quick setup.
            </div>
          ) : (
            <div className="space-y-3">
              {listQuery.data?.beneficiaries.map((b) => (
                <div
                  key={b.id}
                  className="p-4 rounded-xl border border-slate-200 hover:border-slate-300 transition flex flex-wrap items-center justify-between gap-3 bg-slate-50/50"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="font-bold text-slate-900 text-sm">{b.name}</p>
                      {b.nickname && (
                        <span className="px-2 py-0.5 rounded-md bg-slate-200/70 text-slate-700 text-[11px] font-medium">
                          {b.nickname}
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-semibold">
                        {b.status}
                      </span>
                    </div>
                    <p className="text-xs font-mono text-slate-600 mt-1">
                      {b.account_number} · {b.bank_code} · {b.currency}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Link
                      href={`/transfers?to=${encodeURIComponent(b.account_number)}`}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold transition"
                    >
                      <Send className="h-3 w-3" />
                      Send
                    </Link>
                    <button
                      type="button"
                      disabled={delMut.isPending}
                      onClick={() => delMut.mutate(b.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-medium transition"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
