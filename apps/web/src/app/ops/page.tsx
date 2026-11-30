'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Activity, Lock, RotateCcw, ShieldAlert, Snowflake, Unlock, Users } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/components/Providers';

export default function OpsPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const isStaff = Boolean(user && user.role !== 'customer');
  const canOpsWrite = Boolean(user && user.role !== 'customer' && user.role !== 'support_agent');

  const [reauthPwd, setReauthPwd] = useState('FinCoreDemo!2026');
  const [reauthed, setReauthed] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const riskQuery = useQuery({
    queryKey: ['risk-alerts'],
    enabled: Boolean(isStaff && user?.role !== 'support_agent'),
    queryFn: () =>
      apiFetch<{
        disclaimer: string;
        alerts: Array<{
          id: string;
          customer_email: string;
          risk_score: string;
          severity: string;
          explanation: string;
          status: string;
          reference_code: string | null;
        }>;
      }>('/risk/alerts'),
  });

  const reconQuery = useQuery({
    queryKey: ['reconciliation'],
    enabled: Boolean(canOpsWrite),
    queryFn: () =>
      apiFetch<{
        runs: Array<{
          id: string;
          status: string;
          total_checked: number;
          matched_count: number;
          mismatch_count: number;
          discrepancy_amount: string;
          created_at: string;
        }>;
        items: Array<{
          id: string;
          provider_event_id: string | null;
          expected_amount: string;
          provider_amount: string;
          match_status: string;
          notes: string;
          resolved: boolean;
        }>;
      }>('/reconciliation/runs'),
  });

  const customersQuery = useQuery({
    queryKey: ['ops-customers'],
    enabled: Boolean(isStaff),
    queryFn: () =>
      apiFetch<{
        users: Array<{
          id: string;
          email: string;
          full_name: string;
          role: string;
          status: string;
          kyc_tier: string | null;
          wallet_count: number;
          total_balance: string;
        }>;
      }>('/customers'),
  });

  const inspectedWalletsQuery = useQuery({
    queryKey: ['ops-user-wallets', selectedUserId],
    enabled: Boolean(isStaff && selectedUserId),
    queryFn: () =>
      apiFetch<{
        wallets: Array<{
          walletId: string;
          accountId: string;
          accountNumber: string;
          label: string;
          status: string;
          balance: string;
        }>;
      }>(`/wallets?userId=${selectedUserId}`),
  });

  const auditQuery = useQuery({
    queryKey: ['audit-logs'],
    enabled: Boolean(isStaff),
    queryFn: () =>
      apiFetch<{
        logs: Array<{
          id: string;
          actor_email: string | null;
          actor_role: string | null;
          action: string;
          resource_type: string;
          outcome: string;
          created_at: string;
        }>;
      }>('/ops/audit-logs?limit=25'),
  });

  const failedJobsQuery = useQuery({
    queryKey: ['failed-jobs'],
    enabled: Boolean(canOpsWrite),
    queryFn: () =>
      apiFetch<{
        failedJobs: Array<{ id: string; job_name: string; error_message: string; attempts: number; status: string }>;
      }>('/ops/jobs/failed'),
  });

  const reauthMut = useMutation({
    mutationFn: () =>
      apiFetch('/auth/reauth', { method: 'POST', body: JSON.stringify({ password: reauthPwd }) }),
    onSuccess: () => {
      setReauthed(true);
      setFeedback({ type: 'ok', text: 'Sensitive-action reauthentication stamped for 5 minutes.' });
    },
    onError: (e: unknown) => {
      setFeedback({ type: 'err', text: e instanceof Error ? e.message : 'Reauthentication failed' });
    },
  });

  const runReconMut = useMutation({
    mutationFn: () => apiFetch('/reconciliation/run', { method: 'POST' }),
    onSuccess: () => {
      setFeedback({ type: 'ok', text: 'Reconciliation batch executed and mismatch report updated.' });
      qc.invalidateQueries({ queryKey: ['reconciliation'] });
      qc.invalidateQueries({ queryKey: ['audit-logs'] });
    },
    onError: (e: unknown) =>
      setFeedback({ type: 'err', text: e instanceof Error ? e.message : 'Reconciliation run failed' }),
  });

  const simAlertMut = useMutation({
    mutationFn: () => apiFetch('/risk/simulate-velocity-alert', { method: 'POST' }),
    onSuccess: () => {
      setFeedback({ type: 'ok', text: 'Simulated velocity spike risk alert scored via FastAPI.' });
      qc.invalidateQueries({ queryKey: ['risk-alerts'] });
    },
    onError: (e: unknown) =>
      setFeedback({ type: 'err', text: e instanceof Error ? e.message : 'Failed to simulate risk alert' }),
  });

  const updateAlertMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'INVESTIGATING' | 'DISMISSED' | 'ESCALATED' }) =>
      apiFetch(`/risk/alerts/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, reviewNotes: `Updated by ${user?.email}` }),
      }),
    onSuccess: () => {
      setFeedback({ type: 'ok', text: 'Risk alert status updated.' });
      qc.invalidateQueries({ queryKey: ['risk-alerts'] });
      qc.invalidateQueries({ queryKey: ['audit-logs'] });
    },
    onError: (e: unknown) =>
      setFeedback({ type: 'err', text: e instanceof Error ? e.message : 'Alert update failed' }),
  });

  const walletStatusMut = useMutation({
    mutationFn: ({ accountId, status }: { accountId: string; status: 'ACTIVE' | 'FROZEN' }) =>
      apiFetch(`/accounts/${accountId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: (_d, vars) => {
      setFeedback({ type: 'ok', text: `Wallet account transitioned to ${vars.status}.` });
      qc.invalidateQueries({ queryKey: ['ops-user-wallets', selectedUserId] });
      qc.invalidateQueries({ queryKey: ['audit-logs'] });
    },
    onError: (e: unknown) =>
      setFeedback({
        type: 'err',
        text: e instanceof Error ? e.message : 'Account status change failed (ensure Sensitive Reauth is stamped)',
      }),
  });

  const retryJobMut = useMutation({
    mutationFn: (jobId: string) => apiFetch(`/ops/jobs/failed/${jobId}/retry`, { method: 'POST' }),
    onSuccess: () => {
      setFeedback({ type: 'ok', text: 'Failed job requeued cleanly.' });
      qc.invalidateQueries({ queryKey: ['failed-jobs'] });
      qc.invalidateQueries({ queryKey: ['audit-logs'] });
    },
    onError: (e: unknown) =>
      setFeedback({ type: 'err', text: e instanceof Error ? e.message : 'Failed job retry error' }),
  });

  return (
    <AppShell title="Operations, Risk Analytics & Reconciliation">
      {!isStaff ? (
        <div className="p-8 bg-white rounded-2xl border border-slate-200 shadow-card text-center max-w-lg mx-auto">
          <p className="text-sm font-semibold text-slate-900">Restricted Operations Workspace</p>
          <p className="text-xs text-slate-600 mt-1">
            Operations console requires a staff role (Support Agent, Operations Analyst, Finance Admin, or Platform
            Admin).
          </p>
        </div>
      ) : (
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

          {/* Reauth & Recon Toolbar */}
          <section className="p-5 bg-white rounded-2xl border border-slate-200/90 shadow-card flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <label htmlFor="ops-reauth" className="sr-only">
                Sensitive reauthentication password
              </label>
              <input
                id="ops-reauth"
                type="password"
                value={reauthPwd}
                onChange={(e) => setReauthPwd(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs w-44"
              />
              <button
                type="button"
                disabled={reauthMut.isPending}
                onClick={() => reauthMut.mutate()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition"
              >
                <Lock className="h-3.5 w-3.5" />
                {reauthMut.isPending ? 'Verifying...' : 'Reauthenticate Sensitive Session'}
              </button>
              {reauthed && (
                <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-semibold">
                  5m Reauth Active
                </span>
              )}
            </div>
            {canOpsWrite && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={simAlertMut.isPending}
                  onClick={() => simAlertMut.mutate()}
                  className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition"
                >
                  Simulate Velocity Risk Alert
                </button>
                <button
                  type="button"
                  disabled={runReconMut.isPending}
                  onClick={() => runReconMut.mutate()}
                  className="px-3.5 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold transition"
                >
                  Run Settlement Reconciliation
                </button>
              </div>
            )}
          </section>

          {/* Customer & Wallet Directory (with Freeze/Activate) */}
          {customersQuery.data && (
            <section className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-card space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Users className="h-4 w-4 text-brand-600" />
                  Customer Directory &amp; Wallet Controls
                </h2>
                <span className="text-xs text-slate-500">{customersQuery.data.users.length} accounts</span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                      <th className="py-2 pr-3">User</th>
                      <th className="py-2 pr-3">Role</th>
                      <th className="py-2 pr-3">KYC Tier</th>
                      <th className="py-2 pr-3 text-right">Wallets</th>
                      <th className="py-2 pr-3 text-right">Total Balance</th>
                      <th className="py-2">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {customersQuery.data.users.map((c) => (
                      <tr key={c.id} className={selectedUserId === c.id ? 'bg-brand-50/50' : 'hover:bg-slate-50/80'}>
                        <td className="py-2.5 pr-3">
                          <p className="font-semibold text-slate-900">{c.full_name}</p>
                          <p className="font-mono text-[11px] text-slate-500">{c.email}</p>
                        </td>
                        <td className="py-2.5 pr-3 font-medium text-slate-700">{c.role}</td>
                        <td className="py-2.5 pr-3">{c.kyc_tier ?? 'INTERNAL'}</td>
                        <td className="py-2.5 pr-3 text-right tabular-nums">{c.wallet_count}</td>
                        <td className="py-2.5 pr-3 text-right font-mono font-semibold tabular-nums">
                          ${Number(c.total_balance).toFixed(2)}
                        </td>
                        <td className="py-2.5">
                          {c.wallet_count > 0 && (
                            <button
                              type="button"
                              onClick={() => setSelectedUserId((prev) => (prev === c.id ? null : c.id))}
                              className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-100 text-[11px] font-semibold"
                            >
                              {selectedUserId === c.id ? 'Hide Wallets' : 'Inspect Wallets'}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {selectedUserId && inspectedWalletsQuery.data && (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                  <p className="text-xs font-bold text-slate-800">Wallet Account Status Controls (Requires Sensitive Reauth)</p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {inspectedWalletsQuery.data.wallets.map((w) => (
                      <div key={w.walletId} className="p-3 rounded-lg bg-white border border-slate-200 flex items-center justify-between gap-2 text-xs">
                        <div>
                          <p className="font-semibold text-slate-900">{w.label}</p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {w.accountNumber} · ${w.balance} · <span className="font-bold">{w.status}</span>
                          </p>
                        </div>
                        {canOpsWrite && (
                          <button
                            type="button"
                            disabled={walletStatusMut.isPending}
                            onClick={() =>
                              walletStatusMut.mutate({
                                accountId: w.accountId,
                                status: w.status === 'ACTIVE' ? 'FROZEN' : 'ACTIVE',
                              })
                            }
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold ${w.status === 'ACTIVE'
                              ? 'bg-rose-100 hover:bg-rose-200 text-rose-800'
                              : 'bg-emerald-100 hover:bg-emerald-200 text-emerald-800'
                              }`}
                          >
                            {w.status === 'ACTIVE' ? (
                              <>
                                <Snowflake className="h-3 w-3" /> Freeze
                              </>
                            ) : (
                              <>
                                <Unlock className="h-3 w-3" /> Activate
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Risk Alerts */}
          {riskQuery.data && (
            <section className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-card space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-amber-600" />
                  FastAPI Risk Alerts
                </h2>
                <span className="text-[11px] px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-900 font-medium">
                  {riskQuery.data.disclaimer}
                </span>
              </div>
              {riskQuery.data.alerts.length === 0 ? (
                <p className="text-xs text-slate-500">No active risk alerts.</p>
              ) : (
                <div className="space-y-2.5">
                  {riskQuery.data.alerts.map((a) => (
                    <div
                      key={a.id}
                      className="p-3.5 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <p className="font-bold text-slate-900">
                          Score {a.risk_score} ({a.severity}) · {a.customer_email ?? 'Synthetic Customer'} ·{' '}
                          <span className="font-mono text-brand-700">{a.status}</span>
                        </p>
                        <p className="text-slate-600 mt-0.5">{a.explanation}</p>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => updateAlertMut.mutate({ id: a.id, status: 'INVESTIGATING' })}
                          className="px-2.5 py-1 rounded-lg bg-sky-100 hover:bg-sky-200 text-sky-900 font-semibold"
                        >
                          Investigate
                        </button>
                        <button
                          type="button"
                          onClick={() => updateAlertMut.mutate({ id: a.id, status: 'ESCALATED' })}
                          className="px-2.5 py-1 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-900 font-semibold"
                        >
                          Escalate
                        </button>
                        <button
                          type="button"
                          onClick={() => updateAlertMut.mutate({ id: a.id, status: 'DISMISSED' })}
                          className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Reconciliation Runs + Items */}
          {reconQuery.data && (
            <section className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-card space-y-4">
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Activity className="h-4 w-4 text-brand-600" />
                Provider Settlement Reconciliation
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                {reconQuery.data.runs.slice(0, 4).map((r) => (
                  <div key={r.id} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900">Run {r.status}</span>
                      <span className="text-[11px] text-slate-500">Checked: {r.total_checked}</span>
                    </div>
                    <p className="text-slate-600 mt-1 tabular-nums">
                      Matched: {r.matched_count} · Mismatches: {r.mismatch_count} · Discrepancy: $
                      {Number(r.discrepancy_amount).toFixed(2)}
                    </p>
                  </div>
                ))}
              </div>

              {reconQuery.data.items.length > 0 && (
                <div className="overflow-x-auto pt-2">
                  <p className="text-xs font-bold text-slate-700 mb-2">Recent Settlement Check Items</p>
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                        <th className="py-2 pr-3">Provider Event</th>
                        <th className="py-2 pr-3 text-right">Expected</th>
                        <th className="py-2 pr-3 text-right">Reported</th>
                        <th className="py-2 pr-3">Match Status</th>
                        <th className="py-2">Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {reconQuery.data.items.slice(0, 8).map((item) => (
                        <tr key={item.id}>
                          <td className="py-2 pr-3 font-mono">{item.provider_event_id ?? 'N/A'}</td>
                          <td className="py-2 pr-3 text-right tabular-nums">${Number(item.expected_amount).toFixed(2)}</td>
                          <td className="py-2 pr-3 text-right tabular-nums">${Number(item.provider_amount).toFixed(2)}</td>
                          <td className="py-2 pr-3">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${item.match_status === 'MATCHED'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-rose-100 text-rose-800'
                                }`}
                            >
                              {item.match_status}
                            </span>
                          </td>
                          <td className="py-2 text-slate-600">{item.notes}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* Immutable Audit Logs & Failed Jobs */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-card">
              <h2 className="text-base font-bold text-slate-900 mb-3">Immutable Audit Trail</h2>
              <div className="space-y-2 max-h-80 overflow-y-auto text-xs pr-1">
                {auditQuery.data?.logs.map((l) => (
                  <div
                    key={l.id}
                    className="p-2.5 rounded-xl border border-slate-100 bg-slate-50 flex justify-between gap-2"
                  >
                    <div>
                      <span className="font-mono font-bold text-slate-900">{l.action}</span>
                      <p className="text-slate-500 mt-0.5">
                        {l.actor_email ?? 'system'} ({l.actor_role ?? 'system'}) · {l.resource_type}
                      </p>
                    </div>
                    <span
                      className={`h-fit px-2 py-0.5 rounded-full text-[10px] font-semibold ${l.outcome === 'SUCCESS' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                        }`}
                    >
                      {l.outcome}
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <section className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-card">
              <h2 className="text-base font-bold text-slate-900 mb-3">Background Worker Dead-Letter Queue</h2>
              {!canOpsWrite ? (
                <p className="text-xs text-slate-500">Dead-letter queue actions require Analyst or Admin privileges.</p>
              ) : failedJobsQuery.data?.failedJobs.length === 0 ? (
                <p className="text-xs text-slate-500 py-8 text-center border border-dashed border-slate-200 rounded-xl">
                  Zero failed jobs in dead-letter queue.
                </p>
              ) : (
                <div className="space-y-2.5 text-xs">
                  {failedJobsQuery.data?.failedJobs.map((j) => (
                    <div
                      key={j.id}
                      className="p-3 rounded-xl border border-rose-200 bg-rose-50 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div>
                        <p className="font-bold text-slate-900">
                          {j.job_name} ({j.status})
                        </p>
                        <p className="text-rose-700 mt-0.5">{j.error_message}</p>
                      </div>
                      {j.status !== 'RETRIED' && (
                        <button
                          type="button"
                          disabled={retryJobMut.isPending}
                          onClick={() => retryJobMut.mutate(j.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Retry Job
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </AppShell>
  );
}
