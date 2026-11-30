'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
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
  const [error, setError] = useState<string | null>(null);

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
      setName('');
      setAccountNumber('');
      setNickname('');
      setError(null);
      qc.invalidateQueries({ queryKey: ['beneficiaries'] });
    },
    onError: (err: unknown) => setError(err instanceof Error ? err.message : 'Could not add beneficiary'),
  });

  const delMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/beneficiaries/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['beneficiaries'] }),
  });

  return (
    <AppShell title="Beneficiaries">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="bg-white rounded-xl border border-slate-200 p-5">
          <h2 className="text-base font-bold text-slate-900 mb-3">Add Verified Beneficiary</h2>
          {error && (
            <div role="alert" className="mb-3 p-2.5 rounded bg-red-50 border border-red-200 text-xs text-red-700">
              {error}
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setError(null);
              addMut.mutate();
            }}
            className="space-y-3"
          >
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Bob Carter"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Account Number</label>
              <input
                required
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                placeholder="FC-USD-10000003"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Bank Code (Simulated)</label>
              <input
                required
                value={bankCode}
                onChange={(e) => setBankCode(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nickname (Optional)</label>
              <input
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={addMut.isPending}
              className="w-full py-2 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold"
            >
              Add Beneficiary
            </button>
          </form>
        </section>

        <section className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-5">
          <h2 className="text-base font-bold text-slate-900 mb-3">Saved Beneficiaries</h2>
          {listQuery.isLoading ? (
            <p className="text-sm text-slate-500">Loading beneficiaries...</p>
          ) : listQuery.data?.beneficiaries.length === 0 ? (
            <p className="text-sm text-slate-500">No beneficiaries added yet.</p>
          ) : (
            <div className="space-y-3">
              {listQuery.data?.beneficiaries.map((b) => (
                <div
                  key={b.id}
                  className="p-4 rounded-lg border border-slate-200 flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <p className="font-semibold text-slate-900">
                      {b.name} {b.nickname ? <span className="text-xs text-slate-500">({b.nickname})</span> : null}
                    </p>
                    <p className="text-xs font-mono text-slate-600">
                      {b.account_number} · {b.bank_code} · {b.currency}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-xs font-semibold">
                      {b.status}
                    </span>
                    <button
                      type="button"
                      onClick={() => delMut.mutate(b.id)}
                      className="px-2.5 py-1 rounded border border-red-200 text-red-700 hover:bg-red-50 text-xs font-medium"
                    >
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
